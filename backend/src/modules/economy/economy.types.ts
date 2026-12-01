export interface EconomyOverview {
  windowHours: number;
  supply: {
    totalCash: number;
    totalBank: number;
    totalSupply: number;
    characterCount: number;
  };
  flowsByReason: Array<{
    reason: string;
    totalInflow: number;
    totalOutflow: number;
    txCount: number;
  }>;
  topEarners: Array<{
    characterId: number;
    fullName: string;
    accountId: number;
    income: number;
    txCount: number;
  }>;
  anomalies: {
    ledgerMismatches: Array<{
      characterId: number;
      fullName: string;
      kind: 'cash' | 'bank';
      balance: number;
      ledger: number;
    }>;
    incomeSpikes: Array<{
      characterId: number;
      fullName: string;
      accountId: number;
      income: number;
      threshold: number;
    }>;
  };
}

export interface EconomyStore {
  getOverview(windowHours: number, spikeThreshold: number): Promise<EconomyOverview>;
}
