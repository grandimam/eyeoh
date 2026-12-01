import { describe, expect, it } from "vitest"
import { BUILT_IN_RECIPES, expandRecipe, recipeFile, recipeName, recipeText } from "./recipes"

describe("recipes", () => {
  it("expand /name into its task, with what's typed after it", () => {
    const task = expandRecipe("/thumbnail make them moody", BUILT_IN_RECIPES)!
    expect(task).toContain("three thumbnail options")
    expect(task.endsWith("make them moody")).toBe(true)
    expect(expandRecipe("/nope", BUILT_IN_RECIPES)).toBeNull()
    expect(expandRecipe("make a thumbnail", BUILT_IN_RECIPES)).toBeNull()
  })

  it("are kept as files, a description and a task", () => {
    const text = recipeText({ description: "Weekly intro", prompt: "Add my intro to $ARGUMENTS." })
    const r = recipeFile("intro", text)
    expect(r).toEqual({ name: "intro", description: "Weekly intro", prompt: "Add my intro to $ARGUMENTS.", builtIn: false })
    expect(expandRecipe("/intro the launch video", [r])).toBe("Add my intro to the launch video.")
    expect(recipeName("/My Weekly Intro!")).toBe("my-weekly-intro")
  })
})
