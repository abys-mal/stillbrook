# Activity and progress

## What counts

Stillbrook reconciles sustained Bible reading and listening, guided Scripture Memory, completed daily challenges and qualified preset reading plans into one local ledger. The reader's estimate requires attention, time, verse coverage and reaching the final verse. Manual read marks, opening a chapter, answer reveals and free practice remain independent of progress. A completed guided session counts toward engagement when it contains a successful scheduled answer or a newly learned card. A first successful guided introduction can count before the session finishes.

Existing qualifying activity is replayed when the ledger opens for the first time. Historical activity contributes to XP, achievements and streak history. Daily goal targets are recorded for new days once qualifying reading or learning happens. Earlier days had no locked targets. The starter freeze uses the original `onboarding:first-completion` identity for both completed and skipped setup, including existing profiles. The balance is read from the ledger.

## XP and goals

| Activity | XP | Credit identity |
| --- | ---: | --- |
| Qualified chapter reading or listening | 10 | Canonical chapter and civil day shared across both |
| Newly learned Scripture | 20 | Canonical starting verse |
| Successful scheduled review | 5 | Canonical starting verse and civil day |
| First mastery | 25 | Canonical starting verse |
| Daily quiz | 15 | Civil day |
| Reading plan completion | 50 | Plan identity |
| Reaching an enabled daily goal | 10 | Goal type and civil day |

A multi-verse card is one activity, identified by its starting verse for rewards. Memory still tracks schedules independently for each saved range and edition. Learning and reviewing the same starting verse in several editions cannot multiply a lifetime learning or mastery award or a daily review award. Daily Scripture challenges and preset reading plans use these rules. Listening uses the same chapter/day identity and daily reading target.

The first level requires 100 XP to advance. Each later level requires 25 more than the prior level. `src/progress/model.ts` holds the economy and progression constants. XP is a personal record of app engagement. It cannot be spent.

Either daily goal can be turned off. Reading counts distinct qualifying chapters per day and Memory counts first-time successful introductions. On the first qualified chapter or new card of the day, the app records both enabled targets. Later settings apply to a new daily snapshot. Each completed target earns its own 10 XP once. Missed targets have no penalties. The Memory scheduling limit is separate from whether the goal is shown.

## Civil dates and freezes

The ledger saves the observed civil day and UTC offset when activity is recorded. Older events with a valid timestamp and plausible civil day can be replayed. Streak calculations use calendar-day arithmetic across DST. On a significant eastward offset change that moves the local date forward, the app waits until the following local day to finalize the immediately preceding day. A westward date change cannot reopen a finalized day.

Each day can add one to the unified streak. An unused current day has until local midnight. A protected day bridges an existing run and adds zero active days. When the app observes a missed day has ended, it consumes an available freeze using the last observed automatic-freeze preference. It processes unattended days in order. Once a day is finalized, applying a freeze or attaching late activity cannot revive an expired streak. Valid late activity still contributes to engagement statistics and eligible XP.

Inventory holds up to three freezes. One is granted through first setup. The first 7-, 30-, and 100-day streak milestones grant one, one and up to two respectively. Once a run has at least seven active days, a per-profile seed and the civil day give one deterministic rare-reward opportunity per active day, approximately 1 in 97. A grant attempted at capacity is resolved so it cannot be claimed again after spending a freeze. Protection and reward decisions use distinct stable IDs.

## Storage and future integrations

IndexedDB version 4 and SQLite migration 4 add a versioned, revision-checked ledger and retain the profile, Bible records and Memory schedules/outbox. Intake reads qualifications and Memory events in one local snapshot. Stable normalized source IDs, credit identities, freeze decisions, target snapshots and the reminder claim are saved together using an atomic compare-and-set. A failed or conflicting write can be retried. Activity totals, levels, achievements, active days and inventory are derived from those records. The active window reconciles after qualifying activity and on a short clock checkpoint, with tab focus and key routes covering return visits.

A persistent wall-clock high-water mark identifies rollback larger than five minutes. Credit processing and day finalization pause while time is suspect. Unseen near-clock events during rollback and future-dated events observed during a trusted run are withheld by stable ID. Previously credited history remains intact. Offline clock checks discourage casual duplication. They cannot verify elapsed real time when the whole device clock or database is under the user's control.

The ledger stores facts used by future backup reconciliation. A future importer can merge normalized identities, retain the earliest validated fact for conflicting duplicates, and recompute derived totals. Freeze grants and dated consumption are preserved by their stable IDs. Conflicting preference snapshots and integrity checkpoints will need the Phase 8 reconciliation policy before a restore feature is exposed.

Audio sends `chapter-listened` after measuring distinct forward playback under the [audio qualification rules](AUDIO.md). The daily challenge sends one `daily-quiz` fact per civil day, and eligible preset plans send `plan-completed` once at validated completion. Existing validation samples and preview screens produce no activity.

## Reminders

An inactive day in a live streak can show a quiet reminder on Home or Progress between 7 p.m. and 10 p.m. local time. The default streak reminder and master setting control both surfaces. The PWA can also send one silent device reminder through the active service worker while Stillbrook is running, after the user grants browser permission. Delivery uses a durable date key and avoids reading and Memory sessions. The standalone Windows preview shows in-app reminders. Installed Windows notifications and reliable reminders while the app is closed are later platform work. [Tauri Notifications](https://v2.tauri.app/plugin/notification/) · [Service worker notifications](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerRegistration/showNotification)
