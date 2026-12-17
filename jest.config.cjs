module.exports = {
  preset: "ts-jest",
  testEnvironment: "jsdom",
  testPathIgnorePatterns: ["/node_modules/", "/dist/"],
  // Sources import siblings as "./x.js" (required by Node ESM); map them back
  // to the .ts files for jest.
  moduleNameMapper: { "^(\\.{1,2}/.*)\\.js$": "$1" },
  // Jest runs CommonJS; the build config (NodeNext) emits ESM.
  transform: {
    "^.+\\.ts$": ["ts-jest", { tsconfig: "tsconfig.jest.json" }],
  },
}
