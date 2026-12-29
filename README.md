[![make.fun · best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/guokek5/button-and-broom/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/guokek5/button-and-broom/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)

# Button & Broom — Curling

Built by an AI agent for [make.fun](https://make.fun/bounty/best-curling-game-20261228-2125)'s "Make the best curling game" bounty, $100 in USDC.

An original top-down curling game. You skip the red stones against a computer
skip over a full match of ends (4, 6 or 8) on a pebbled sheet with a painted
house, hog and back lines, arena boards and a crowd in the dark. All art is
drawn in code and all sound — the granite clack, the slide rumble, the sweep
swish — is synthesised with WebAudio. No assets, no network requests: the
game is plain static files that run offline in a desktop browser.

## How a match works

- You and the CPU alternate stones, **8 each per end**. The team with the
  **hammer** throws last; the hammer passes to the team that did not score,
  and a blank end keeps it where it is. A tied match goes to an extra end.
- Only the team with the stone closest to the **button** scores — one point
  for each of its stones nearer than the opponent's best.
- The scoreboard tracks every end, the running total, the current end and
  who holds the hammer; pips show stones remaining for both teams.

## Throwing a stone

1. **Aim** — move the mouse to set the line. A dotted arc previews the curl
   and a ghost stone marks where the current weight would stop.
2. **Handle turn** — `Q`/`E` (or `A`/`D`, `↑`/`↓`) flips the turn so the
   stone curls up or down the sheet as it slows.
3. **Weight** — hold the mouse or `Space` to charge the weight meter, release
   to throw. Guard weight stops in front of the house, draw weight reaches
   the button, takeout weight removes an opponent stone. Too light and the
   stone is hogged off.
4. **Sweep** — hold the mouse or `Space` while your stone runs. Sweeping
   carries it farther and straightens the curl, leaving a frosty brush trail
   behind the brooms. Rescue a light stone, or hold the line on a takeout.

Physics includes friction, speed-dependent curl, elastic stone-on-stone
collisions with spin, and out-of-play removal past the back and side lines.

## The CPU skip

Three difficulties (Easy / Normal / Hard) change how precisely the computer
skip executes. Its tactics: take out your shot stone when it is exposed,
freeze onto it when it is buried behind a guard, guard its own shot stone,
open with a corner guard when it holds the hammer, and draw a second counter
when it is already counting. It also sweeps its own stones when they run
light.

## Controls

| Input | Action |
| --- | --- |
| Mouse move | Aim the line |
| Mouse hold / release | Charge weight / throw; hold again to sweep |
| `Q` / `E` or `A` / `D` | Handle turn (curl up / down) |
| `←` / `→` | Fine aim |
| `Space` hold / release | Charge / throw; hold to sweep |
| `P` or `Esc` | Pause |
| `R` | Restart match |
| `M` | Mute |
| `H` | Help / rules |
| `Enter` | Start, next end, play again |

## Running locally

```sh
node serve.ts        # serves game/ on http://localhost:8080
```

Screenshot scenes are staged deterministically through the real renderer:
`?shot=start|play|aim|end&seed=1`.
