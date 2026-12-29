# Snake

A polished, dependency-free take on the classic Snake game, built with plain HTML, CSS, and JavaScript. It features a hand-drawn cartoon look, a 20×20 board, two game modes, nine speed levels, saved high scores, synthesized sound effects, and touch controls.

## Play

Open `index.html` directly in a browser, or serve the folder locally:

```bash
python3 -m http.server 8000
```

Then visit <http://localhost:8000>.

No build step or installation is required. The page loads Bricolage Grotesque and DM Sans from Google Fonts, with system fallbacks if you are offline.

## Controls

| Action | Input |
| --- | --- |
| Steer | Arrow keys or `W` `A` `S` `D` |
| Start / pause / resume / play again | `Space` or `Enter` (when not focused on a button) |
| Pause / resume | `P` or `Esc` |
| Touch | On-screen direction pad or swipe directly on the board |
| Sound | Speaker button in the top-right corner |
| Game mode | **Infinity** / **Classic** switch in the side panel (between runs) |

The game pauses automatically if you switch tabs or apps.

## Modes

- **Infinity (default):** the walls wrap. Leaving one side of the board brings the snake back on the opposite side, so only biting its own body ends the run.
- **Classic:** the walls are solid. Hitting a wall or your own body ends the run.

You can switch modes from the Game Mode panel whenever a run is not in progress. The mode buttons are locked while playing or paused. Your choice is remembered on the next visit, and Infinity is used by default.

## Rules

- Eat each apple for **10 points** and grow one segment.
- Every **3 apples** raises your level and speeds the snake up, up to level 9.
- In Infinity mode, a quick golden flash around the board marks a wrap through the wall.
- Filling all 400 squares clears the board.
- Your best score (shared across both modes), sound preference, and game mode are stored in `localStorage`.

## Files

- `index.html` — page structure and inline icons
- `styles.css` — layout, theme, animation, and responsive styles
- `game.js` — game loop, collision and scoring logic, canvas rendering, input, and sound
