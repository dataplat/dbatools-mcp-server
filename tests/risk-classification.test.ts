import { classifyCommand } from "../src/tool-registry.js";
import { loadHelpIndex } from "../src/help-indexer.js";

describe("classifyCommand", () => {
  it.each([
    ["Get-DbaDatabase", "readonly"],
    ["Test-DbaConnection", "readonly"],
    ["Export-DbaScript", "change"],
    ["Export-DbaDbTableData", "change"],
    ["Test-DbaReplLatency", "change"],
    ["ConvertTo-DbaXESession", "change"],
    ["Watch-DbaDbLogin", "change"],
    ["Test-DbaLastBackup", "destructive"],
    ["Export-DbaCredential", "destructive"],
    ["Export-DbaLinkedServer", "destructive"],
    ["Export-DbaLogin", "destructive"],
    ["Export-DbaInstance", "destructive"],
    ["Remove-DbaDatabase", "destructive"],
  ])("%s is %s", (name, level) => {
    expect(classifyCommand(name)).toBe(level);
  });
});

describe("loaded help index", () => {
  const index = loadHelpIndex();

  it("classifies with the current rules, not the generated file's", () => {
    for (const name of ["Test-DbaLastBackup", "Export-DbaLogin", "Watch-DbaDbLogin"]) {
      expect(index[name].riskLevel).not.toBe("readonly");
    }
  });

  it("has no readonly Export-* command", () => {
    const readonlyExports = Object.values(index)
      .filter((c) => c.name.startsWith("Export-") && c.riskLevel === "readonly")
      .map((c) => c.name);
    expect(readonlyExports).toEqual([]);
  });
});
