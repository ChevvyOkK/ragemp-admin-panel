import amqp, { type ChannelModel, type ConfirmChannel } from 'amqplib';
import {
  buildGameCommand,
  DEAD_LETTER_EXCHANGE,
  DEAD_LETTER_QUEUE,
  QUEUES,
  type AdminGameCommandType,
  type AdminGamePayload,
} from '../contract/game-commands.js';

export interface GameCommandPublisher {
  publish<T extends AdminGameCommandType>(type: T, payload: AdminGamePayload<T>): Promise<boolean>;
  isConnected(): boolean;
  close(): Promise<void>;
}

export const noopPublisher: GameCommandPublisher = {
  publish: async () => false,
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

  constructor(private readonly url: string) {}

  async connect(): Promise<void> {
    if (this.closing) return;
    const connection = await amqp.connect(this.url);
    const channel = await connection.createConfirmChannel();
    await declareGameTopology(channel);

    connection.on('close', () => {
      this.channel = undefined;
      this.connection = undefined;
    });
    connection.on('error', () => {
      this.channel = undefined;
    });

    this.connection = connection;
    this.channel = channel;
  }

  isConnected(): boolean {
    return this.channel !== undefined;
  }

  async publish<T extends AdminGameCommandType>(
    type: T,
    payload: AdminGamePayload<T>,
  ): Promise<boolean> {
    if (!this.channel) {
      try {
        await this.connect();
      } catch {
        return false;
      }
    }
    const channel = this.channel;
    if (!channel) return false;

    const command = buildGameCommand(type, payload);
    try {
      await new Promise<void>((resolve, reject) => {
        channel.sendToQueue(
          QUEUES.toGame,
          Buffer.from(JSON.stringify(command)),
          { persistent: true, contentType: 'application/json', messageId: command.id },
          (err) => (err ? reject(err) : resolve()),
        );
      });
      return true;
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    this.closing = true;
    this.channel = undefined;
    await this.connection?.close().catch(() => undefined);
    this.connection = undefined;
  }
}
