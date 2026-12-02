// Recipes: what a creator asks for again and again, as Claude Code's slash
// commands. Type /name in the ask box (and anything after it, which fills in
// $ARGUMENTS); the recipe's words go to the agent as the task. Some are built
// in; a project keeps its own in .jovio/recipes/<name>.md (a description on
// its first line as "description: …", then the task), and the agent saves
// one when the creator asks it to.

export interface Recipe {
  name: string // without the slash
  description: string
  prompt: string // the task; $ARGUMENTS is what's typed after the name
  builtIn: boolean
}

export const BUILT_IN_RECIPES: Recipe[] = [
  {
    name: "produce",
    description: "From a brief: jovio plans the main cut, Shorts, thumbnails…, you pick, it makes each",
    prompt: "$ARGUMENTS", // the window plans a production with what's typed after it
    builtIn: true,
  },
  {
    name: "init",
    description: "Set up the notes: the channel, its audience, its style, its brand",
    prompt:
      "Set up the notes for this channel. First look at what's in the project (the recordings, the boards, the folder's files) and work out what you can: what the channel is about, who it's for, how it looks and sounds. Then ask me about what you can't tell, a question at a time, with options where you can. Then write the notes with write_notes, keeping its headings, and set the brand with set_brand if you learned it. Tell me in a sentence what you wrote. $ARGUMENTS",
    builtIn: true,
  },
  {
    name: "tidy",
    description: "Tighten the selected video: long pauses, filler words, captions, loudness",
    prompt: "Tidy the selected video (or the project's main recording, making a board for it if it has none): shorten pauses over about 0.7 s, cut filler words, turn captions on and even the loudness to -14 LUFS. Don't cut anything that changes the meaning. $ARGUMENTS",
    builtIn: true,
  },
  {
    name: "thumbnail",
    description: "Three thumbnail options for the video, in the brand",
    prompt:
      "Make three thumbnail options for the selected video (or the project's main recording): each a new 1280×720 design board built on the thumbnail component, with a different striking frame from the video (grab_frame) and a different short headline (four words at most) that makes people want to click. Look at each with look_at_board and fix what doesn't read at a small size. Name them for their idea. $ARGUMENTS",
    builtIn: true,
  },
  {
    name: "shorts",
    description: "The best moments of the video as vertical Shorts",
    prompt:
      "Find the two or three best moments in the selected video (or the project's main recording) for Shorts: 20 to 60 seconds each, self-contained, with a strong first line. Make each a 9:16 version of the video (make_version) that keeps only that moment (keep_only on the new board), with captions on. Name each for what it's about. $ARGUMENTS",
    builtIn: true,
  },
  {
    name: "package",
    description: "Titles, a description and chapters, written to package.md",
    prompt:
      "Write the YouTube package for the selected video (or the project's main recording), from its transcript and the notes: five title options (under 60 characters, specific, no clickbait the video doesn't deliver), a description (two short paragraphs, the first line hooking), and chapters with timestamps in the cut's time (the first at 0:00). Save it as package.md in the project folder with write_text_file, and tell me the title you'd pick. $ARGUMENTS",
    builtIn: true,
  },
]

// recipeFile parses a project's recipe file.
export function recipeFile(name: string, text: string): Recipe {
  const m = /^\s*description:\s*(.+)\n/i.exec(text)
  return { name, description: m ? m[1]!.trim() : "a recipe of this project", prompt: (m ? text.slice(m[0].length) : text).trim(), builtIn: false }
}

// recipeText is a recipe as its file.
export function recipeText(r: { description: string; prompt: string }): string {
  return `description: ${r.description.replace(/\n/g, " ").trim()}\n\n${r.prompt.trim()}\n`
}

// expandRecipe turns "/name the rest" into the task, if name is a recipe.
export function expandRecipe(request: string, recipes: Recipe[]): string | null {
  const m = /^\/([a-z0-9][a-z0-9-]*)\b\s*([\s\S]*)$/i.exec(request.trim())
  if (!m) return null
  const r = recipes.find((x) => x.name.toLowerCase() === m[1]!.toLowerCase())
  if (!r) return null
  const args = m[2]!.trim()
  return r.prompt.includes("$ARGUMENTS") ? r.prompt.replace(/\$ARGUMENTS/g, args).trim() : `${r.prompt}${args ? `\n\n${args}` : ""}`
}

// recipeName is a name a recipe can have: lowercase words with dashes.
export function recipeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/^\//, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
}
