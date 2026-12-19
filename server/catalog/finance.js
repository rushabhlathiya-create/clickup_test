// Card & Finance games (all `ui` kind: React components in src/games/finance). See racing.js for the entry shape.
// Select option values are strings because the settings panel emits strings; the game logic converts with Number().
const difficulty = (def = "normal") => ({
  key: "difficulty", label: "Difficulty", type: "select", default: def,
  options: [{ value: "easy", label: "Easy" }, { value: "normal", label: "Normal" }, { value: "hard", label: "Hard" }],
});
const opts = (pairs) => pairs.map(([value, label]) => ({ value, label }));

export default [
  {
    id: "card-management",
    title: "Card Management Simulator",
    description: "Open packs, build a deck, duel an AI dealer with mana and shields, then upgrade or sell cards to grow your coin pile.",
    difficulty: "medium",
    thumbnail: "🃏|#312e81|#db2777",
    config: {
      kind: "ui", maxScore: 20000, maxScorePerSecond: 150, goalScore: 2500, canComplete: true,
      settings: [
        difficulty(),
        { key: "startingCoins", label: "Starting coins", type: "select", default: "200", options: opts([["100", "100"], ["200", "200"], ["300", "300"]]) },
        { key: "matches", label: "Matches per season", type: "select", default: "10", options: opts([["8", "8 matches"], ["10", "10 matches"], ["12", "12 matches"]]) },
      ],
      controls: [
        { keys: "Click / Tab + Enter", action: "Buy packs, edit deck, upgrade, sell" },
        { keys: "1-4", action: "Play the numbered card in your hand" },
        { keys: "E", action: "End your turn" },
      ],
      touch: [],
    },
  },
  {
    id: "business-finance",
    title: "Business Finance Simulator",
    description: "Run a small shop month by month: set prices, buy stock, hire staff, spend on marketing and borrow wisely. Never run out of cash.",
    difficulty: "medium",
    thumbnail: "🏪|#064e3b|#facc15",
    config: {
      kind: "ui", maxScore: 200000, maxScorePerSecond: 1000, goalScore: 8000, canComplete: true,
      settings: [
        difficulty(),
        { key: "startingCash", label: "Starting cash", type: "select", default: "10000", options: opts([["5000", "$5,000"], ["10000", "$10,000"], ["20000", "$20,000"]]) },
        { key: "months", label: "Length", type: "select", default: "12", options: opts([["12", "12 months"], ["18", "18 months"]]) },
      ],
      controls: [
        { keys: "Sliders (arrows)", action: "Set price and marketing budget" },
        { keys: "Tab + Enter", action: "Order stock, hire, borrow, repay" },
        { keys: "Close month button", action: "Settle sales, costs and events" },
      ],
      touch: [],
    },
  },
  {
    id: "banking-management",
    title: "Banking Management Game",
    description: "Be the bank manager: judge loan applications, price credit, keep reserves and capital healthy and survive bank runs and recessions.",
    difficulty: "hard",
    thumbnail: "🏦|#0c4a6e|#94a3b8",
    config: {
      kind: "ui", maxScore: 50000, maxScorePerSecond: 300, goalScore: 700, canComplete: true,
      settings: [
        difficulty(),
        { key: "quarters", label: "Length", type: "select", default: "16", options: opts([["12", "12 quarters"], ["16", "16 quarters"], ["24", "24 quarters"]]) },
      ],
      controls: [
        { keys: "Approve / Deny buttons", action: "Decide each loan application" },
        { keys: "Sliders (arrows)", action: "Set lending margin and deposit rate" },
        { keys: "Tab + Enter", action: "Borrow from or repay the central bank, end the quarter" },
      ],
      touch: [],
    },
  },
  {
    id: "stock-market",
    title: "Stock Market Simulator",
    description: "Trade eight stocks across four sectors as news breaks. Buy, sell and short against random-walk prices and finish with a bigger portfolio.",
    difficulty: "medium",
    thumbnail: "📈|#052e16|#22c55e",
    config: {
      kind: "ui", maxScore: 200000, maxScorePerSecond: 2000, goalScore: 1500, canComplete: true,
      settings: [
        difficulty(),
        { key: "startingCash", label: "Starting cash", type: "select", default: "10000", options: opts([["5000", "$5,000"], ["10000", "$10,000"], ["50000", "$50,000"]]) },
        { key: "days", label: "Trading days", type: "select", default: "60", options: opts([["30", "30 days"], ["60", "60 days"], ["90", "90 days"]]) },
        { key: "speed", label: "Day speed", type: "select", default: "slow", options: opts([["off", "Manual only"], ["slow", "Slow (3s)"], ["normal", "Normal (1.5s)"], ["fast", "Fast (0.6s)"]]) },
      ],
      controls: [
        { keys: "↑ / ↓", action: "Select a stock" },
        { keys: "N", action: "Advance to the next day" },
        { keys: "Tab + Enter", action: "Buy, sell, short or cover" },
      ],
      touch: [],
    },
  },
  {
    id: "investment-management",
    title: "Investment Management Game",
    description: "Split your wealth across stocks, bonds, real estate, savings and crypto each year and outlast booms, recessions and inflation to beat the 60/40 benchmark.",
    difficulty: "medium",
    thumbnail: "💼|#1e1b4b|#38bdf8",
    config: {
      kind: "ui", maxScore: 100000, maxScorePerSecond: 3000, goalScore: 6000, canComplete: true,
      settings: [
        difficulty(),
        { key: "startingWealth", label: "Starting wealth", type: "select", default: "100000", options: opts([["50000", "$50,000"], ["100000", "$100,000"], ["250000", "$250,000"]]) },
        { key: "years", label: "Years", type: "select", default: "20", options: opts([["10", "10 years"], ["20", "20 years"], ["30", "30 years"]]) },
      ],
      controls: [
        { keys: "Sliders (arrows)", action: "Set asset class weights (must total 100%)" },
        { keys: "= button", action: "Put the remaining percentage into that asset" },
        { keys: "Run year button", action: "Rebalance and play the year" },
      ],
      touch: [],
    },
  },
  {
    id: "financial-strategy",
    title: "Financial Strategy Game",
    description: "Live ten years of money decisions: pay down debt, build an emergency fund, insure against shocks and invest your way to financial independence.",
    difficulty: "hard",
    thumbnail: "💰|#78350f|#fde047",
    config: {
      kind: "ui", maxScore: 60000, maxScorePerSecond: 500, goalScore: 12000, canComplete: true,
      settings: [
        difficulty(),
        { key: "years", label: "Years to reach the goal", type: "select", default: "10", options: opts([["7", "7 years"], ["10", "10 years"], ["15", "15 years"]]) },
      ],
      controls: [
        { keys: "Sliders (arrows)", action: "Split your surplus: emergency fund, investing, debt" },
        { keys: "Tab + Enter", action: "Choose lifestyle, insurance and decision cards" },
        { keys: "Live quarter button", action: "Advance one quarter" },
      ],
      touch: [],
    },
  },
];
