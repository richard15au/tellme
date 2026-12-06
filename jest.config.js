module.exports = {
  testEnvironment: "node",
  roots: ["<rootDir>/src/logic"],
  transform: { "^.+\\.tsx?$": ["ts-jest", { tsconfig: { strict: true, esModuleInterop: true, target: "es2020", module: "commonjs", types: ["jest"] }, diagnostics: { warnOnly: false } }] },
};
