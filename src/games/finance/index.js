// Maps game ids to their module loaders. See src/games/README.md.
export default {
  "card-management": { kind: "ui", load: () => import("./CardGame.jsx") },
  "business-finance": { kind: "ui", load: () => import("./BusinessGame.jsx") },
  "banking-management": { kind: "ui", load: () => import("./BankGame.jsx") },
  "stock-market": { kind: "ui", load: () => import("./StockGame.jsx") },
  "investment-management": { kind: "ui", load: () => import("./InvestGame.jsx") },
  "financial-strategy": { kind: "ui", load: () => import("./LifeGame.jsx") },
};
