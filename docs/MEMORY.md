# Scripture Memory

## Cards and practice

A card is a canonical Scripture range plus an edition ID. Re-adding an identical range and edition reuses the card. Collections contain card IDs and share those cards' schedules. Changing a collection never resets progress. An overlapping range or another edition is a separate card. The reader and Memory resolve text through the same Bible pack and numbering adapter. A saved card references its edition and range so Scripture text is never copied into progress data.

Guided review and free practice each have one resumable session. A session saves its ordered questions, edition, strictness and current draft. Free practice may use a verse, a range, an individual collection entry, or a whole collection. It can use unsaved Scripture or a themed collection directly. Practice saves its own draft and results without creating library cards, changing schedules, consuming daily goals or emitting activity events.

## Guided scheduling

Stillbrook uses the versioned `sm2-v1` adaptation of [Piotr Woźniak's SM-2 algorithm](https://super-memory.org/english/ol/sm2.htm).

1. Each new card starts with a flashcard. A verse or passage counts as one card. The first graded attempt consumes one of the day's new-card slots, including when recall was unsuccessful. An active session keeps its planned queue and answer settings when preferences change. New sessions use the new settings.
2. Put due cards first. Among due cards, put the last failed recalls first, then lower ease, then the oldest due date. Fill remaining new-card slots in order added. Review batches contain up to 20 cards. Reviewing due cards does not consume new-card slots.
3. Flashcard ratings Again, Hard, Good and Easy map to grades 1, 3, 4 and 5. Typed or arranged answers use grade 4 for a normalized match, grade 3 for similarity at least 92%, grade 2 at or above 55%, and grade 1 otherwise. Similarity is twice the aligned token count divided by the combined length. Blank scores average the individual blanks.
4. Grades 3–5 count as successful. Ease starts at 2.5 and updates as `roundToHundredth(oldEase + 0.1 − (5 − grade) × (0.08 + (5 − grade) × 0.02))`, with a floor of 1.3. A lapse resets consecutive successes and strong recall count, reduces ease, and schedules the card the next day. Successful intervals are 1 day, then 6 days, then the previous interval multiplied by the updated ease and rounded upward. Intervals are capped at 365 days.
5. A missed review returns the card to gentler exercises focused on cues. A card with ease of 1.65 or less stays in that cue rotation until it has three consecutive passes. After three consecutive passes, a latest grade of 4 or 5 restores challenging recall and arrangement. The ease score still controls the interval and review priority. A card is currently mastered after four consecutive successes, an interval of at least 21 days, and at least two grade-4 or better full, progressive or reference recall exercises. Mastered cards remain scheduled. The first learned and mastered timestamps are retained even after a later lapse. A grade of 3 can be the final successful review when prior strong recalls already satisfy the mastery threshold. Progress accepts the recorded first-mastery transition and deduplicates its 25 XP credit by canonical starting verse across translations.
6. The due date and daily goal use the local calendar date at grading. Calendar arithmetic operates on the date components and works across month, year and daylight-saving boundaries. ISO timestamps record the actual events.

## Exercises and answers

English uses word boundaries for blanks, removal and first-letter cues. Chinese uses grapheme boundaries for individual character blanks and progressive removal, and language-aware segmenting for phrase arrangement and first-character hints. Arrangement order and hidden positions are deterministic for a saved session so resuming restores the same puzzle.

Flexible mode ignores punctuation and English case, normalizes whitespace and accepts simplified/traditional equivalents through OpenCC. Standard mode keeps punctuation and the chosen Chinese script while normalizing English letter case, whitespace, compatibility-width variants and typographic quotes. Exact mode compares Unicode graphemes with case, punctuation and spacing after canonical normalization and line-ending normalization. Reference recall compares canonical locations, accepting localized names and aliases, full-width separators and single-chapter shorthand. The answer must identify the verse or range.

Feedback shows the source answer and highlights missing, changed or out-of-order text. For very long mismatches the comparison summarizes the unmatched region after a bounded alignment pass. Flashcards use self-ratings. The keyboard can reveal or advance with Enter, check a typed answer with Ctrl or Command + Enter, and rate a revealed flashcard with keys 1–4 while focus is on the exercise. Normal Tab and button activation work throughout.

## Storage and Phase 4 handoff

SQLite migration 3 and IndexedDB version 3 add separate memory state and outbox records. Writes compare revisions and retry a conflicting snapshot against the newer data. A guided grade validates the session ID and cursor, then updates the schedule and appends events in one transaction. Draft updates are checkpointed while editing and flushed on pause and advancement. A sudden crash may lose the last uncommitted edits.

The durable events use `schemaVersion: 1`, stable IDs, an ISO timestamp, a local day and a session ID. Card events also record the range, translation, grade and card ID. The session event records the card count.

| Type | Trigger | Stable ID suffix or scope |
| --- | --- | --- |
| `verse-learned` | First successful guided attempt for a card | Card ID + `:learned` |
| `scheduled-review-completed` | A graded guided answer for a card that already has a schedule | Session ID + cursor + `:review` |
| `verse-mastered` | First attainment of mastery for a card | Card ID + `:mastered` |
| `review-session-completed` | Last answer committed for a guided session | Session ID + `:complete` |

The [activity ledger](ACTIVITY.md) consumes these records idempotently by event ID. The database preserves the observed local day for future replay. Free practice emits no events.

## Phase 9B · Interactive review and practice

- **Build the passage** studies one new clause at a time and asks for recall of everything covered so far. Verse boundaries and punctuation guide segmentation. Longer clauses use English or Chinese word boundaries and passages are limited to ten practice units. **Reconstruct the passage** uses the same pieces with accessible ordered buttons.
- **Read, hide, and recall** supports repeating the study and answer loop. Progressive concealment can hide individual words or Chinese characters, or whole clauses. A missed final attempt offers a return to a gentler mask. Typed exercises support optional prefix feedback, first letters or Chinese phrase cues, and explicit reveals. A revealed or hinted typed response can pass but cannot earn a strong recall grade.
- **Practice one phrase** supports an explicit free-practice choice or a repeated-miss recommendation. A guided question targets the difficult phrase before asking for full recall. Saved-card attempts collect bounded phrase evidence under the existing translation-specific ID. Other practice remains ephemeral beyond the resumable session. Free practice never changes the review interval or awards activity credit.
- The planner prioritizes a targeted exercise after two misses on one phrase, varies the previous weak prompt, reintroduces long passages with cumulative recall, and changes retrieval style after a long gap. Due dates, daily new-card limits, qualification, and mastery still use the existing schedule and ledger.
- A matching WEB or CUV chapter can be played and replayed from a single-chapter question. The app identifies the chapter-level fallback and shares playback with the existing Audio Bible.
