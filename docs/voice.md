# Orbit Axis voice

Decided by Erik on 2026-12-08, after a ChatGPT UI review: **the blend.**

| Share | Voice | What it brings |
|---|---|---|
| 55% | **Quiet Observatory** | Precise, calm, contemplative. Observes the sky *with* the reader; never claims to know their fate. |
| 30% | **Human Cosmos** | Warmth and reflection. Astrology as a language for looking at a life, not a verdict on it. |
| 15% | **Celestial Instrument** | Direct and exploratory. The confidence of a tool that has done the maths. |

**The line underneath everything:** *Observe the sky. Understand the symbols. Explore yourself.*

## The pattern: measured, then explained

Orbit borrows WavRead's grammar. A real measurement comes first in bold tabular numerals, and a plain-English serif line comes next to say what it means.

> **0%** illuminated
> The Moon is about to start a new cycle.

> **16° 35′** Sagittarius
> The Sun is two thirds of the way through the sign.

The astronomy is measured. The astrology is interpretation. Say which is which.

**Never fake a measurement.** No compatibility percentages, energy scores, luck meters or "73% aligned". If the engine did not calculate it, it is not a number.

## Rules

| Avoid | Prefer |
|---|---|
| The universe has a message for you. | Here's what's changing in your sky. |
| Mercury retrograde will disrupt your relationships. | Mercury retrograde is traditionally associated with revisiting conversations. |
| Your cosmic destiny awaits. | The patterns in your chart are worth a look. |
| Unlock your highest vibration. | Try another angle on it. |
| You will experience transformation today. | Today leans toward endings more than beginnings. |
| The planets are aligned in your favour. | Two of your placements are in easy contact today. |

- **Symbols are "associated with" or "read as". They never decide.** No sentence tells a reader who they are.
- **Specific beats atmospheric.** Every warm line must stand on a placement, a phase or a time the engine produced.
- **A quiet day is said plainly.** Do not manufacture significance.
- **Useful without a tap.** A notification or headline must be worth reading on its own; no bait, no "awaits", no questions written to provoke a tap.
- **No em dashes in user-facing copy.** Use a full stop or a colon.
- **Plain words first, jargon second.** Advanced mode may add a house or an aspect name; default mode never does.

## Samples

| Place | Line |
|---|---|
| Today headline | The beginning of another lunar cycle. |
| Today body | The Moon is about to turn new in Sagittarius, a moment traditionally linked with a wider view. |
| Daily Reading label | The Daily Signal |
| Prediction (Today) | Today: loose ends close faster than new things open. |
| Empty chart | Every chart begins with a moment. Tell us when and where you were born, and Orbit will rebuild the sky as it was. |
| Planet sheet | Venus · Scorpio · Direct. **2° 57′**. Venus is commonly read as what a person values and moves toward. |
| Push | New Moon tonight at 6:51 PM. Today: conversations land better than plans. |
| Error | The sky didn't load just now. Your last reading is still here. |

## Where it applies

Every user-facing string: Today, Sky, Chart, Atlas, notifications, empty states, errors, App Store text. The Atlas's own tone rules (`public/symbol-atlas/entries-planets.js`) already match this and stay in force.
