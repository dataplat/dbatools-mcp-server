import { loadHelpIndex, searchCommands } from "../src/help-indexer.js";

describe("searchCommands with aliases in the index", () => {
  const index = loadHelpIndex();

  it("the index has aliases with a null verb", () => {
    expect(index["Get-DbaRegisteredServer"].verb).toBeNull();
  });

  it("filters by verb without throwing and includes aliases", () => {
    const names = searchCommands(index, { verb: "Get", limit: 1000 }).map((c) => c.name);
    expect(names).toContain("Get-DbaDatabase");
    expect(names).toContain("Get-DbaRegisteredServer");
  });

  it("filters by noun without throwing and includes aliases", () => {
    const names = searchCommands(index, { noun: "RegisteredServer", limit: 1000 }).map((c) => c.name);
    expect(names).toContain("Get-DbaRegisteredServer");
  });
});
