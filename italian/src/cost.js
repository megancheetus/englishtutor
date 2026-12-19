// Conta tokens e calcula o custo das chamadas ao Claude.
// Preços em US$ por 1 milhão de tokens (tabela oficial em platform.claude.com/docs/en/about-claude/pricing).
const PRICES = {
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-opus-5-5': { input: 4, output: 20 },
};
const CACHE_WRITE = 1.25; // gravar no cache custa 1,25x a entrada
const CACHE_READ = 0.1; // ler do cache custa 0,1x a entrada

export class CostTracker {
  constructor(model) {
    this.model = model;
    this.price = PRICES[model];
    this.calls = 0;
    this.totals = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };
  }

  /** Soma o usage de uma resposta e devolve o custo dela em US$. */
  add(usage) {
    if (!usage) return 0;
    const u = {
      input: usage.input_tokens ?? 0,
      cacheWrite: usage.cache_creation_input_tokens ?? 0,
      cacheRead: usage.cache_read_input_tokens ?? 0,
      output: usage.output_tokens ?? 0,
    };
    for (const k of Object.keys(u)) this.totals[k] += u[k];
    this.calls++;
    return this.costOf(u);
  }

  costOf(u) {
    if (!this.price) return NaN;
    const { input, output } = this.price;
    return (u.input * input + u.cacheWrite * input * CACHE_WRITE + u.cacheRead * input * CACHE_READ + u.output * output) / 1e6;
  }

  get total() {
    return this.costOf(this.totals);
  }

  summary() {
    const t = this.totals;
    const tokens = `${t.input + t.cacheWrite + t.cacheRead} tokens de entrada (${t.cacheRead} do cache), ${t.output} de saída`;
    const cost = this.price ? `US$ ${this.total.toFixed(4)}` : `preço de ${this.model} desconhecido`;
    return `💰 **Custo desta conversa:** ${cost} — ${this.calls} chamadas ao Claude, ${tokens}.`;
  }
}

export function formatUsd(value) {
  return Number.isNaN(value) ? '?' : `US$ ${value.toFixed(5)}`;
}
