import amqp, { type ChannelModel, type ConfirmChannel } from 'amqplib';
import {
  DEAD_LETTER_EXCHANGE,
  DEAD_LETTER_QUEUE,
  QUEUES,
  type AdminGameCommand,
} from '../contract/game-commands.js';

const CONFIRM_TIMEOUT_MS = 10_000;

export interface GameCommandPublisher {
  /** Resolves once the broker has confirmed the message; rejects on any failure. */
  send(command: AdminGameCommand): Promise<void>;
  isConnected(): boolean;
  close(): Promise<void>;
}

export const noopPublisher: GameCommandPublisher = {
  send: async () => {
    throw new Error('AMQP_URL is not configured');
  },
  isConnected: () => false,
  close: async () => undefined,
};

export async function declareGameTopology(channel: ConfirmChannel): Promise<void> {
  // Must match ragemp-rp-server arguments exactly to avoid PRECONDITION_FAILED on assertQueue.
  await channel.assertExchange(DEAD_LETTER_EXCHANGE, 'fanout', { durable: true });
  await channel.assertQueue(DEAD_LETTER_QUEUE, { durable: true });
  await channel.bindQueue(DEAD_LETTER_QUEUE, DEAD_LETTER_EXCHANGE, '');
  await channel.assertQueue(QUEUES.toGame, {
    durable: true,
    deadLetterExchange: DEAD_LETTER_EXCHANGE,
  });
}

export class RabbitGamePublisher implements GameCommandPublisher {
  private connection?: ChannelModel;
  private channel?: ConfirmChannel;
  private closing = false;
  private connecting?: Promise<void>;

  constructor(private readonly url: string) {}

  async connect(): Promise<void> {
    if (this.closing) return;
    const connection = await amqp.connect(this.url);
    let channel: ConfirmChannel;
    try {
      channel = await connection.createConfirmChannel();
      await declareGameTopology(channel);
    } catch (err) {
      await connection.close().catch(() => undefined);
      throw err;
    }

    const reset = () => {
      if (this.connection === connection) {
        this.channel = undefined;
        this.connection = undefined;
      }
    };
    connection.on('close', reset);
    connection.on('error', reset);
    channel.on('close', reset);
    channel.on('error', reset);

    this.connection = connection;
    this.channel = channel;
  }

  isConnected(): boolean {
    return this.channel !== undefined;
  }

  async send(command: AdminGameCommand): Promise<void> {
    if (!this.channel) {
      this.connecting ??= this.connect().finally(() => {
        this.connecting = undefined;
      });
      await this.connecting;
    }
    const channel = this.channel;
    if (!channel) throw new Error('RabbitMQ channel is not available');

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('Timed out waiting for the broker confirm')),
        CONFIRM_TIMEOUT_MS,
      );
      channel.sendToQueue(
        QUEUES.toGame,
        Buffer.from(JSON.stringify(command)),
        { persistent: true, contentType: 'application/json', messageId: command.id },
        (err) => {
          clearTimeout(timer);
          if (err) reject(err instanceof Error ? err : new Error(String(err)));
          else resolve();
        },
      );
    });
  }

  async close(): Promise<void> {
    this.closing = true;
    this.channel = undefined;
    await this.connection?.close().catch(() => undefined);
    this.connection = undefined;
  }
}
