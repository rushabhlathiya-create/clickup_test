// Simulation & Strategy games (see server/catalog/racing.js for the entry shape).
// Select options use string values; the game modules convert them where a number is needed.
const levels = (labels) => labels.map(([value, label]) => ({ value, label }));
const difficultyOptions = levels([["easy", "Easy"], ["normal", "Normal"], ["hard", "Hard"]]);

export default [
  {
    id: "city-builder",
    title: "City Building Simulator",
    description: "Lay roads, zone homes, shops and factories, keep the lights on and the budget balanced as your city grows.",
    difficulty: "medium",
    thumbnail: "🏙️|#0f766e|#1d4ed8",
    config: {
      kind: "canvas",
      maxScore: 30000,
      maxScorePerSecond: 60,
      goalScore: 450,
      canComplete: true,
      settings: [
        { key: "difficulty", label: "Difficulty", type: "select", default: "normal", options: difficultyOptions },
        { key: "size", label: "Map size", type: "select", default: "medium", options: levels([["small", "Small (20x16)"], ["medium", "Medium (25x20)"], ["large", "Large (30x24)"]]) },
        { key: "terrain", label: "Terrain", type: "select", default: "plains", options: levels([["plains", "Open plains"], ["river", "River valley"], ["lakes", "Lakes"]]) },
        { key: "years", label: "Years to play", type: "range", default: 15, min: 10, max: 25, step: 5 },
      ],
      controls: [
        { keys: "Click / drag", action: "Build with the selected tool" },
        { keys: "E", action: "Next tool" },
        { keys: "← →", action: "Lower / raise taxes" },
        { keys: "Space", action: "Toggle fast forward" },
      ],
      touch: ["left", "right", "extra", "action"],
    },
  },
  {
    id: "business-management",
    title: "Business Management Simulator",
    description: "Run a company for several quarters: hire departments, develop products, set prices and out-compete your rivals.",
    difficulty: "hard",
    thumbnail: "📈|#4c1d95|#0e7490",
    config: {
      kind: "ui",
      maxScore: 50000,
      maxScorePerSecond: 150,
      goalScore: 1000,
      canComplete: true,
      settings: [
        { key: "industry", label: "Industry", type: "select", default: "software", options: levels([["software", "Software"], ["hardware", "Hardware"], ["consumer", "Consumer goods"]]) },
        { key: "difficulty", label: "Difficulty", type: "select", default: "normal", options: difficultyOptions },
        { key: "quarters", label: "Quarters", type: "select", default: "12", options: levels([["8", "8 quarters"], ["12", "12 quarters"], ["16", "16 quarters"]]) },
      ],
      controls: [
        { keys: "Tab", action: "Move between controls" },
        { keys: "Enter / Space", action: "Press a button" },
        { keys: "← →", action: "Adjust price and marketing sliders" },
      ],
      touch: [],
    },
  },
  {
    id: "traffic-management",
    title: "Traffic Management Simulator",
    description: "Switch the lights, keep cars flowing, give ambulances priority and avoid crashes and gridlock.",
    difficulty: "medium",
    thumbnail: "🚦|#14532d|#b45309",
    config: {
      kind: "canvas",
      maxScore: 20000,
      maxScorePerSecond: 40,
      goalScore: 1200,
      canComplete: true,
      settings: [
        { key: "grid", label: "Road grid", type: "select", default: "3x2", options: levels([["2x2", "2 x 2 junctions"], ["3x2", "3 x 2 junctions"], ["3x3", "3 x 3 junctions"]]) },
        { key: "traffic", label: "Traffic", type: "select", default: "normal", options: levels([["light", "Light"], ["normal", "Normal"], ["heavy", "Heavy"]]) },
        { key: "lights", label: "Signals", type: "select", default: "assist", options: levels([["assist", "Assist (auto cycle, you override)"], ["manual", "Manual only"]]) },
        { key: "duration", label: "Shift length", type: "select", default: "90", options: levels([["60", "60 seconds"], ["90", "90 seconds"], ["120", "120 seconds"]]) },
        { key: "emergency", label: "Emergency vehicles", type: "boolean", default: true },
      ],
      controls: [
        { keys: "Click", action: "Switch that junction's lights" },
        { keys: "Arrows", action: "Select a junction" },
        { keys: "Space", action: "Switch the selected junction" },
      ],
      touch: ["left", "right", "up", "down", "action"],
    },
  },
  {
    id: "construction-simulator",
    title: "Construction Simulator",
    description: "Win building contracts: raise foundations, columns, beams and floors within budget and deadline without a collapse.",
    difficulty: "hard",
    thumbnail: "🏗️|#7c2d12|#ca8a04",
    config: {
      kind: "canvas",
      maxScore: 6000,
      maxScorePerSecond: 25,
      goalScore: 1500,
      canComplete: true,
      settings: [
        { key: "difficulty", label: "Difficulty", type: "select", default: "normal", options: difficultyOptions },
        { key: "crane", label: "Crane", type: "select", default: "standard", options: levels([["standard", "Standard (reach 12, fast)"], ["heavy", "Tower crane (reach 17, slower)"]]) },
        { key: "contracts", label: "Contracts", type: "select", default: "3", options: levels([["2", "2 contracts"], ["3", "3 contracts"], ["4", "4 contracts"], ["5", "5 contracts"]]) },
      ],
      controls: [
        { keys: "Click / drag", action: "Place the selected piece" },
        { keys: "E", action: "Next piece (foundation, column, beam, floor, demolish)" },
        { keys: "Arrows + Space", action: "Move the cursor / place" },
        { keys: "Q", action: "Inspect and deliver the contract" },
      ],
      touch: ["left", "right", "up", "down", "action", "extra", "extra2"],
    },
  },
  {
    id: "resource-management",
    title: "Resource Management Game",
    description: "Lead a small colony: gather wood, stone, food and energy, assign workers, build production chains and survive raids and droughts.",
    difficulty: "medium",
    thumbnail: "🏕️|#14532d|#92400e",
    config: {
      kind: "ui",
      maxScore: 30000,
      maxScorePerSecond: 100,
      goalScore: 1500,
      canComplete: true,
      settings: [
        { key: "difficulty", label: "Difficulty", type: "select", default: "normal", options: difficultyOptions },
        { key: "days", label: "Length", type: "select", default: "30", options: levels([["20", "20 days"], ["30", "30 days"], ["40", "40 days"]]) },
        { key: "start", label: "Starting resources", type: "select", default: "standard", options: levels([["lean", "Lean"], ["standard", "Standard"], ["rich", "Rich"]]) },
        { key: "events", label: "Random events", type: "boolean", default: true },
      ],
      controls: [
        { keys: "Tab", action: "Move between controls" },
        { keys: "Enter / Space", action: "Press a button (assign, build, end day)" },
      ],
      touch: [],
    },
  },
];
