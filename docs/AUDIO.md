# Audio playback and content

## Listening

Open **Audio Bible** from the Bible reader. Select a recording edition, book and chapter. The headphones shortcut plays the displayed chapter when its visible translations share one available narration. With separate English and Chinese editions on screen, use the Audio Bible selector to choose. Browse the **Hymnal** to play a recording, keyboard accompaniment or a personal attachment. A saved playlist plays in its listed order. Favorites follow the displayed list. Add a specific performance with **Play next**.

The compact player survives route changes. Open it for transport, a keyboard-operable timeline, speed, volume and mute, a sleep timer, download controls, and the companion text. Music adds shuffle, repeat and track queue controls. Narration advances to the next chapter by default. On reopening the app, the last track and position are available to resume by pressing Play. The compact player’s speaker opens a volume popover. The expanded player and Settings share the same percentage and mute behavior. At zero, Unmute restores the last positive setting. The sleep timer applies to the current app session. The browser handles media-key support and background throttling.

## Licensed catalogs

The versioned [audio manifest](../src/audio/manifest.json) lists the exact URLs, canonical chapter mapping, performer or producer and rights notices. It contains metadata. The recorded collections remain on their publisher hosts.

| Catalog | Coverage and performance | Recording rights and access |
| --- | --- | --- |
| World English Bible | 66 books, 1,189 chapters. David Williams, 2000–2001. American English, single human narrator. This recording uses an early WEB revision. Stillbrook displays its local WEB 2020 reader text as a separately labeled companion. | AudioTreasure dedicates this recording to the public domain without restriction. Stream and download from AudioTreasure. Copies may be shared under the recording grant. [Publisher recording and rights](https://www.audiotreasure.com/webindex.htm) |
| Chinese Union Version | 66 books, 1,189 chapters. Mandarin multi-reader edition published by 信望愛資訊中心 (FHL). The rights notice credits 丁同蔚、劉儷、朱惠慈、陳昭珊、張耿聞、楊弟兄. Coverage is shared between the reader's two CUV scripts. FHL's spoken edition and the installed companion text can differ by wording and versification. | FHL owns the recording and specifies the GNU Free Documentation License. The foundation expressly authorizes copying and redistribution of its recordings for commercial and noncommercial purposes and allows changes that preserve meaning. The Mandarin notice names GNU FDL without a version, so the included GNU FDL 1.3 uses the choice in Section 10. Retain credits and applicable notices. FHL publishes downloadable chapter MP3s. The player links to the rights statement and includes the GNU FDL text in its offline shell. The independent CUV reader packs retain their existing distribution restrictions. [Chapter catalog](https://bible.fhl.net/new/audio_hb.php) · [Rights holder's detailed notice](https://www.fhl.net/gb/fhl/fhl8.html#media) · [GNU FDL](https://www.gnu.org/licenses/fdl-1.3.html) |
| Instrumental hymns | Twenty-two selected AudioTreasure catalog recordings, including twelve added in Phase 9C Part II. | AudioTreasure dedicates these recordings to the public domain (2005) and offers per-track downloads and redistribution. [Source and grant](https://publicdomainaudiobibles.com/Hymns.html) |
| English vocal hymns | Three live congregational tracks by Capitol Hill Baptist Church. *Holy, Holy, Holy* and *O Come, O Come, Emmanuel* were recorded in 2014. *Praise to the Lord, the Almighty* was recorded in 2019. | The publishing church explicitly allows free copying and sharing and offers download links. Its notice prohibits selling these files or including them in sold products. Stillbrook uses the publisher's MP3 objects with source links and credits. [Publisher recording and rights](https://www.capitolhillbaptist.org/resources/music/) |
| Keyboard accompaniment | 140 MIDI files from Phase 5. The engine renders their notes to a restrained polyphonic keyboard sound in a background worker. The original melodies, arrangers and MIDI-source notices stay with their hymnal records. | See the exact per-hymn attribution in the [hymn catalog](../public/resources/hymns.json) and [Phase 5 content report](RESOURCES.md). Personal MIDI and audio attachments retain their owner's terms. |


### Phase 9C Part II recording additions

Added 12 instrumentals from the existing AudioTreasure catalog for Stillbrook's installed hymn texts and scores. Joy to the World, Silent Night, O Sacred Head, Now Wounded, Breathe on Me, Breath of God, I Need Thee Every Hour, Praise My Soul The King Of Heaven, Be Still My Soul, The Old Rugged Cross, The Church's One Foundation, What A Friend We Have In Jesus, Joyful, Joyful, We Adore Thee, For The Beauty Of The Earth. The exact title-to-recording mapping is in the [acquisition and validation script](../tools/acquire-audio.mjs). The recordings remain on the publisher's server. Its notice dedicates the 2005 recordings to the public domain and offers per-track downloads. The host's general public-domain notice refers to the United States. [Recording catalog and grant](https://publicdomainaudiobibles.com/Hymns.html) · [Publisher's territory notice](https://publicdomainaudiobibles.com/Legal.html)

Requested the first 260,000 bytes of each recording via the publisher's authorized download endpoint and decoded the resulting samples. All 12 decoded as stereo 44.1 kHz MP3. Sample mean levels were −22.9 to −14.8 dBFS and peaks were −4.8 to −1.1 dBFS. These are checks of the encoded samples and serving, with extended subjective listening and regional clearance still open. Additional Chinese vocal recordings and replacement Mandarin narration remain future acquisition work.

No verified Chinese vocal track was matched to either Chinese hymn yet. Hymn lyrics represent Stillbrook's hymnal edition and may differ from the sung stanza order. There are no reliable verse-level or lyric-level timing files for these recordings. The player shows chapter Scripture or hymn stanzas as readable text without automatic highlighting.

## Reproduce and evaluate

From the project root, the following retrieves only public index documents. It does not collect whole recording archives.

```powershell
New-Item -ItemType Directory -Force .cache/audio | Out-Null
curl.exe -fsSL https://www.audiotreasure.com/webindex.htm -o .cache/audio/audiotreasure.source
curl.exe -fsSL https://bible.fhl.net/new/audio_hb.php -o .cache/audio/fhl.source
curl.exe -fsSL https://publicdomainaudiobibles.com/content/mp3/Hymns/chapters.json -o .cache/audio/hymns.source
curl.exe -fsSL https://www.capitolhillbaptist.org/resources/music/ -o .cache/audio/chbc.source
node tools/acquire-audio.mjs --write
node tools/acquire-audio.mjs --check-urls
node tools/acquire-audio.mjs --check-book-edges
curl.exe -fsS --max-filesize 262144 -r -262144 https://www.audiotreasure.com/content/WEBD_AT/zipfiles/WEB_OT_Audio.zip -o .cache/audio/webd-ot-zip-tail.bin
curl.exe -fsS --max-filesize 262144 -r -262144 https://www.audiotreasure.com/content/WEBD_AT/zipfiles/WEB_NT_Audio.zip -o .cache/audio/webd-nt-zip-tail.bin
node tools/acquire-audio.mjs --check-archive-index
```

AudioTreasure's ZIP archive directories resolve broken HTML index filenames for Song of Solomon, Lamentations 5, both Thessalonians books, and all five one-chapter books. The catalog also includes the available Zechariah 14 MP3 missing from the HTML player index. The complete WEB filename map can be verified by downloading only the two archive tails. The acquisition script maps FHL's default Mandarin catalog with the publisher's public audio API and checked chapter samples. The prebuild checks canonical counts, URLs, uniqueness and hymn mappings. The network verification checks representative chapters across both testaments, the longest Psalm and all selected hymns. The broader check verifies the first and last chapter of each book. Catalog completeness is established from the source indexes and, for WEB, corroborated against all 1,189 filenames in the publisher archives. A complete listening and verse alignment audit remains open.

Catalog selection excluded synthetic narration services, restricted linking and unnamed recording rights. The chosen narration comes from named humans, and the hymn set uses identifiable accompaniment or congregational performances. Published media is used as-is. Edge decoded both narrations of Psalm 23 (52.7 s and 59.1 s), the selected *Holy, Holy, Holy* vocal (194.0 s), and *A Mighty Fortress* piano (157.6 s). The four samples measured roughly −20.5 to −18.3 dBFS RMS, with at most 0.003% of decoded samples near full scale. Windows also verified playback directly from the publishers. These are sample checks of the recording signals and transport. Compare voice level, spoken wording, opening silence, rhythmic pacing and accompaniment timbre in an extended listening pass before wider distribution.

## Local storage and reliability

A single HTML media element serves Windows WebView2 and the PWA. MIDI is rendered into a temporary WAV in a Web Worker and played by that same player. It supports bounded Standard MIDI File formats 0 and 1 with metrical time. It uses a keyboard voice and omits percussion. Some browser, format, output device and acoustic differences require final playtesting.

Private hymn attachments stay with the Resources store. Offline media blobs and their checksums live separately in the current browser/WebView2 profile. Playback preferences and resume positions use that profile's local storage. Windows can save individual recordings or a sequential book queue from the allowlisted publishers using bounded HTTPS Range requests, with no redirect following. The browser can stream both narrations and all listed hymns. Same-origin media or publishers returning appropriate CORS headers can also be saved in the PWA. The current church recording host allows this. AudioTreasure and FHL do not currently expose those headers for their recording objects. Stillbrook indicates the Windows option for their offline chapters and instrumentals.

Completed saves survive a failed or cancelled batch. Retry starts at the first unsaved chapter. An interrupted chapter starts over. The player checks media type, header, byte count where supplied and a stored SHA-256 before offline playback. The digest detects local corruption and is established at download time. The publishers do not provide an independent SHA-256 for these media files. Media is never precached by the service worker. Individual files are limited to 48 MiB, and Stillbrook caps this cache at 2 GiB subject to the runtime's lower quota. Corrupt or stale cache entries are removed and can be re-downloaded. Browser storage eviction and system media controls after the application closes remain platform-dependent.

## Mandarin playback quality follow-up

The Mandarin catalog remains FHL's human-read CUV (66 books, 1,189 chapters). Across Genesis 1, Psalm 23, Matthew 1, John 3, Romans 1 and Revelation 1, Edge decoded matching noise from the direct publisher MP3 and Ogg files. After aligning the two decodes, quiet-window signal correlations ranged from 0.993 to 0.998 and the quiet-window level changed by at most 0.15 dB between encodings. The shared Stillbrook player uses the same publisher bytes for direct and cached playback. This evidence points to noise already present in both published encodings. [FHL catalog](https://bible.fhl.net/new/audio_hb.php) · [FHL recording terms](https://www.fhl.net/gb/fhl/fhl8.html#media)

| Alternative | Finding |
| --- | --- |
| Spring CUV | Human reading of the same translation. The publisher identifies complete coverage, although its FHL-media Genesis 1 URL returned 404. In five comparable chapters, pauses were 12–20 dB below stronger voiced passages compared with roughly 26–29 dB for the existing FHL selection. A separate reuse grant for the Spring audio was not verified. [Spring project](https://springbible.fhl.net/Voice/spring.html) |
| AudioTreasure Mandarin catalog | Genesis 1, Psalm 23 and John 3 were decoded. Pauses were approximately 23–25.5 dB below stronger voiced passages, slightly closer to the speech level than in the matched FHL samples. The specific recording's redistribution permission is unclear on the Mandarin catalog. [AudioTreasure Mandarin catalog](https://www.audiotreasure.com/mp3/Mandarin/menu.htm) |
| Everest Audio Bible | Complete human narration under an edition-specific text grant. Its recording notice limits sharing and personal listening and requires approval for other uses. [Everest recording notice](https://www.everestaudiobible.org/index.php) |
| eBible Fellowship, Audio Power, Faith Comes By Hearing | Streaming and personal download options from the publishers or licensed services. A reuse grant for integrating the actual recordings in Stillbrook was not verified. [eBible Fellowship audio](https://fenli.org/audio/bible) · [Audio Power CUV](https://theaudiopower.org/translations/cuv/) · [FCBH-attributed catalog](https://thehistoricfaith.com/audio-bible/language/chinese) |
| LibriVox, Eliran Wong and World Chinese Bible | LibriVox explicitly dedicates its recordings to the U.S. public domain, and its CUV group has seven works. Eliran Wong uses text-to-speech. World Chinese Bible is a different translation. [LibriVox CUV](https://librivox.org/group/616) · [Eliran Wong CUV audio](https://github.com/eliranwong/MP3_ChineseUnionVersion_mandarin) · [World Chinese Bible](https://publicdomainaudiobibles.com/content/mp3/WCB/) |

Open the expanded Mandarin player and turn on **Reduce background noise** to try the optional filter. The recording rights holder permits non-substantive modifications. Stillbrook uses a 55 Hz high-pass filter and a gradual reduction of up to 6 dB in pauses, with short lookahead to protect speech onsets. Across the six FHL MP3 samples above, the quietest non-silent windows dropped **4.67–5.51 dB**, and the strongest voiced windows changed by **0–0.01 dB**. These are waveform measurements from representative sections, not a listener survey or a claim that hiss during speech has disappeared.

Windows prepares a copy in memory from saved bytes or an approved HTTPS transfer. The browser can apply the same filter when verified local bytes are available. Ordinary FHL browser streaming continues in its original form because the publisher does not send cross-origin fetch permission. Preparing a chapter may add startup time. The setting is off by default. Preparation falls back to the original if decoding fails, the audio is stereo, or duration exceeds 20 minutes.

The player retains the canonical IDs, original cached MP3s, SHA-256 checks and existing listening progress. Prepared audio is temporary and never becomes a new cached download. The manifest marks the exact FHL source as eligible for the filter. Run `node tools/check-narration-quality.mjs <local chapter paths>` to decode samples in Edge and measure quiet and voiced windows before and after using the production signal processor.

### Phase 9A source check

Talking Bibles catalogs all 66 books of its Mandarin Chinese Union Version as recording `0053-01-BB`. Edge decoded the publisher's streams for Genesis 1, Psalm 23, and John 3. The table reports the level difference between quiet and stronger voiced windows in the original files. A larger gap means the measured quiet windows are farther below speech level.

| Chapter | Talking Bibles | Current FHL |
| --- | ---: | ---: |
| Genesis 1 | 55.56 dB | 25.91 dB |
| Psalm 23 | 44.71 dB | 28.08 dB |
| John 3 | 41.29 dB | 29.04 dB |

These samples identify a candidate with quieter pauses. Pronunciation, pacing, hiss during speech, and consistency across the edition still need listening checks. The publisher's Mandarin catalog gave no verifiable reuse permission for this recording. Its separately identified public-domain English KJV grant applies to that edition. [Talking Bibles Mandarin catalog](https://listen.talkingbibles.org/en/language/cmn) · [Mandarin John](https://listen.talkingbibles.org/en/language/cmn/04_john) · [English KJV notice](https://listen.talkingbibles.org/en/language/eng)

Harvest Church NY hosts a human CUV reading by Wang Taofeng from Rock Audio Ministry. Its notice reserves rights and requests that listeners avoid duplication. Everest's recording terms permit listening and link sharing and require permission for other use. FHL's current index also lists 31 alternate Proverbs chapter links. That set offers only one book, and its quality was not sampled here. [Harvest Church NY audio Bible](https://hcny.org/audible/) · [Everest download terms](https://www.everestaudiobible.org/mp3-download) · [FHL chapter index](https://bible.fhl.net/new/audio_hb.php)

Stillbrook retains the existing FHL recordings and optional cleanup. For any future replacement, establish a documented basis for in-app streaming and offline saves, then check all chapter endpoints and compare pronunciation, verse alignment, pacing, and noise during speech across the edition.

## Phase 9F.1 Mandarin recording decision

Checked December 10, 2026. Talking Bibles still lists Mandarin CUV recording `0053-01-BB` across 66 books and provides a public chapter player. Its invitation to share the web page supports sharing links. Independent application streaming, local caching, offline saving, mirroring, bundling and redistribution still need an exact-recording grant. Use the catalog and published player for evaluation. [Mandarin recording catalog](https://listen.talkingbibles.org/en/language/cmn), [publisher contact](https://www.talkingbibles.org/contact-us).

Prior matched decodes for Genesis 1, Psalm 23 and John 3 found quieter pause windows in the candidate. A useful next comparative listening set adds Proverbs 3 and Romans 8 across wisdom and epistle narration, with Matthew 5 for sustained speech. The current check verified the published book coverage and recording ID. A direct human listening comparison of pronunciation, reading comfort, passage alignment and noise during speech remains outstanding. No new recording was integrated. [Genesis](https://listen.talkingbibles.org/en/language/cmn/01_genesis), [Psalms](https://listen.talkingbibles.org/en/language/cmn/19_psalms), [John](https://listen.talkingbibles.org/en/language/cmn/04_john), [Romans](https://listen.talkingbibles.org/en/language/cmn/06_romans).

The current FHL catalog remains the licensed in-app option. Its detailed media terms apply to the owned recording and include GNU FDL requirements. Browser offline save remains constrained by FHL's browser download headers. Faith Comes By Hearing’s alternative is available through its licensed platform. The platform listing does not establish a standalone Stillbrook save or redistribution grant, so it is a secondary candidate. [FHL rights](https://www.fhl.net/gb/fhl/fhl8.html#media), [FCBH-attributed Proverbs](https://www.thehistoricfaith.com/zh/audio-bible/listen/cmnunv/proverbs/20), unsent recording inquiry.

## Qualified listening

Narration tracks keep a union of distinct forward-played intervals, keyed by recording and civil day. A sample must fit observed real playback and selected rate, and is broken on a seek, a stall, a track change, muting or a long timer gap. Qualification requires at least 70% of the recorded duration and at least the smaller of 18 real seconds or 35% of its duration. Partial evidence checkpoints are bounded and can survive a same-day restart. The duration and evidence are checked again when the progress ledger reads the event. The first completion for a canonical chapter and civil day is retained across duplicate play and both narrated editions.

Qualified listening and reading share the existing 10 XP chapter/day award, daily reading goal and unified streak. The dashboard separately shows distinct chapters listened to. Music, imported media, sample audio and merely seeking to the end earn no credit. See the [activity ledger rules](ACTIVITY.md) for local clock and reconciliation behavior.

## Playback start diagnostics

Development builds keep a short in-memory trace of playback requests, media readiness, buffering, play completion or rejection, and first observed progress. In production Edge tests, set the sessionStorage entry `stillbrook:diagnose-playback` to `1` before starting playback. Failed audio tests attach the trace when available. It contains timing, events and media state codes. The trace stays local and is capped at 48 entries.
