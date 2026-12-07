### Terminal

- The desktop app's helper processes use less memory with several terminals open. Terminals drawn with WebGL share a
  drawing surface only as large as the terminals on screen need; each font's glyph atlas grows with the glyphs drawn
  instead of starting at its largest size; and a terminal in a hidden tab or a pane hidden by a zoom frees its canvas
  until it is shown again.
