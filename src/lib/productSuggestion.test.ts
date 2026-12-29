import { describe, expect, it } from "vitest";
import { formCategoryFor, suggestionQuery } from "./productSuggestion";

describe("manual form product suggestions", () => {
  it("searches the brand box and name box together", () => {
    expect(suggestionQuery("", "Nestig")).toBe("Nestig");
    expect(suggestionQuery("crib", "Nestig")).toBe("Nestig crib");
    expect(suggestionQuery("Nestig crib", "nestig")).toBe("Nestig crib");
    expect(suggestionQuery("Nestig crib", "")).toBe("Nestig crib");
  });

  it("maps a picked result to the form's categories", () => {
    expect(formCategoryFor({ name: "Halo SleepSack", category: "swaddle" })).toBe("sleep_sack");
    expect(formCategoryFor({ name: "Dr. Brown's Glass Bottle", category: "bottle" })).toBe("bottle");
    expect(formCategoryFor({ name: "Halo Bassinest Bassinet", category: "crib" })).toBe("bassinet");
    expect(formCategoryFor({ name: "Mystery thing", category: "" })).toBe("");
  });
});
