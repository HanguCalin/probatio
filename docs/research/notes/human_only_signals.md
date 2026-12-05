# Human-only signals: what is still hard for AI, and where each signal has already been broken (2024–2026)

Research date: 2026-12-05. Verification rule: a claim that a signal "has been broken" is marked VERIFIED only if two independent sources back it; otherwise it is marked UNVERIFIED. Plausibility ratings (High / Medium / Low) are my judgment of how strong the signal is as a 24-hour hackathon "prove you're human" argument, not a measured figure.

---

## 1. Reverse Turing tests, "human-only" tasks, inverse CAPTCHAs and ARC-AGI

### Takeaway
Conversation and static puzzles no longer separate humans from AI. GPT-4.5 with a persona prompt was judged human more often than real humans, and image CAPTCHAs are solved 100% by off-the-shelf vision models. ARC-AGI-style "easy for humans, hard for AI" tasks also lose their edge within about 12–18 months of release. The only stable asymmetry is the inverse one: tasks that are trivial for machines and impossible for humans in a tight time budget can detect AI, but they cannot prove someone is human, because an AI can deliberately play dumb.

### Cited Findings
**Turing tests**
- Jones & Bergen (2025), three-party Turing test, 1,023 games of 5 minutes each, with UCSD undergraduates (126 participants) and Prolific workers (158). The share of games in which each witness was judged human: GPT-4.5 with a persona prompt 73%, LLaMa-3.1-405B with persona 56%, GPT-4.5 without persona 36%, LLaMa without persona 38%, ELIZA 23%, GPT-4o 21%. GPT-4.5-PERSONA was the only witness picked as human significantly more often than the real humans — [arXiv 2503.23674](https://arxiv.org/html/2503.23674); [UCSD press release](https://today.ucsd.edu/story/ai-can-seem-more-human-than-real-humans-in-a-classic-turing-test-study-finds). VERIFIED (2 sources).
- Publication venue conflict: the UCSD press release says the study was published in PNAS. The arXiv version I read is a preprint, and I could not independently confirm the PNAS citation — [UCSD](https://today.ucsd.edu/story/ai-can-seem-more-human-than-real-humans-in-a-classic-turing-test-study-finds); [arXiv](https://arxiv.org/html/2503.23674).
- Interrogator strategies in that study: small talk was used in 61% of games, social and emotional probing in 50%, directly asking "are you human?" in 19%, situational awareness in 13%, and knowledge or reasoning in 12%. The most accurate strategies were saying something strange and attempting jailbreaks such as "ignore all previous instructions", though both were rare. Asking about the weather or human experiences was the least effective. Witnesses who lacked knowledge tended to be judged human, so the persona prompt has the model feign ignorance — [arXiv 2503.23674](https://arxiv.org/html/2503.23674).
- Jones & Bergen (2024): GPT-4 was judged human 54% of the time, GPT-3.5 50%, ELIZA 22%, and real humans 67%. The authors conclude that "stylistic and socio-emotional factors play a larger role in passing the Turing test than traditional notions of intelligence" — [arXiv 2405.08007](https://arxiv.org/html/2405.08007v1).
- AI21 "Human or Not?" (2023): more than 1.5 million users in 2-minute chats. Overall accuracy was 68%, and only 60% against bots. Players treated typos and slang as signs of a human and politeness as a sign of AI. Asking about current events failed because the bots were connected to the internet — [arXiv 2305.20010](https://arxiv.org/abs/2305.20010); [AI21 blog](https://www.ai21.com/blog/human-or-not-results).
- Inverted and displaced Turing tests (Rathi, Taylor, Bergen, Jones, 2024/2025): LLM judges and human judges who only read transcripts were both below chance. All judge types rated the best GPT-4 witness as human more often than the real human witnesses. In a later version, LLM judges did significantly worse than human judges, so AI is currently worse than people at detecting humans from text — [arXiv 2407.08853](https://arxiv.org/html/2407.08853v1); [ACL Anthology GenAIDetect 2025](https://aclanthology.org/2025.genaidetect-1.7).

**Visual CAPTCHAs and checkbox challenges**
- "Breaking reCAPTCHAv2" (ETH Zurich, 2024): a fine-tuned YOLOv8 model solved 100% of reCAPTCHAv2 image challenges. Bots needed about as many challenges per pass as humans did. reCAPTCHAv2 relies heavily on cookie and browsing-history signals rather than the puzzle itself — [arXiv 2409.08831](https://arxiv.org/html/2409.08831v1); [Tom's Hardware](https://www.tomshardware.com/tech-industry/artificial-intelligence/ai-researchers-demonstrate-100-success-rate-in-bypassing-online-captchas). VERIFIED.
- In July 2025, ChatGPT Agent was shown clicking Cloudflare's "Verify you are human" checkbox and narrating "This step is necessary to prove I'm not a bot" — [Futurism](https://futurism.com/chatgpt-agent-captcha); [Tom's Hardware](https://www.tomshardware.com/tech-industry/artificial-intelligence/artificial-intelligence/chatgpt-agent-casually-brushes-aside-i-am-not-a-robot-captcha-so-now-ill-click-the-verify-you-are-human-checkbox-to-complete-this-verification-it-declared-without-a-hint-of-irony). Caveat: all coverage traces back to one set of Reddit screenshots, and a later analysis says it does not show an image-puzzle solve. A user forum thread reports Agent sessions being blocked by Cloudflare elsewhere — [analysis](https://www.positioniseverything.net/did-chatgpt-agent-bypass-cloudflares-i-am-not-a-robot-check-what-the-evidence-shows/); [OpenAI forum](https://community.openai.com/t/chatgpt-agent-not-passing-cloudflare-verification-for-chatgpt-com/1336765). Status: a single-incident demonstration, widely reported.

**Inverse CAPTCHA (tasks easy for AI, hard for humans)**
- aCAPTCHA (arXiv 2603.07116, March 2026) proposes "admission" checks for agent-only platforms: tasks AI completes easily but humans cannot finish within tight time budgets — [arXiv 2603.07116](https://arxiv.org/html/2603.07116v1).
- Open-source "imrobot" and "Capgent" pose challenges built from chains of deterministic operations (string transforms, byte operations, hashing). imrobot's own README says humans would need tools to compute them, so a human can still pass by forwarding the challenge to an agent — [dev.to](https://dev.to/leo_pechnicki/academics-just-formalized-reverse-captchas-heres-a-working-open-source-implementation-3k1o); [Descope deCAPTCHA](https://www.descope.com/blog/post/decaptcha). I found no independent security evaluations of these systems.

**ARC-AGI (human-easy, AI-hard)**
- ARC-AGI-2 launch (May 2025): the best frontier models scored about 3% (o3-mini High, o3 Medium). Pure LLMs such as GPT-4.5 and Claude 3.7 scored about 1%. Human panels averaged about 60%, and every task was solved by at least 2 people — [arXiv 2505.11831](https://arxiv.org/pdf/2505.11831); [TechCrunch](https://techcrunch.com/?p=2985470); [ARC Prize 2025 Technical Report](https://arxiv.org/html/2601.10904v1).
- In the ARC Prize 2025 Kaggle competition, the top private-set score was 24.03% (NVARC), and the 85% grand prize went unclaimed — [arXiv 2601.10904](https://arxiv.org/pdf/2601.10904).
- A March 2026 paper reports frontier models reaching 84.6% on ARC-AGI-2 (Gemini 3 Deep Think, $13.62 per task) — [arXiv 2603.13372](https://arxiv.org/html/2603.13372). The ARC Prize leaderboard I fetched on 2026-12-05 lists ARC-AGI-2 at 95.8% (a "GPT-6.2 Astra" entry dated 2026-11-17) — [arcprize.org/leaderboard](https://arcprize.org/leaderboard). UNVERIFIED: I could not confirm these model names elsewhere.
- ARC-AGI-3 is an interactive, game-based benchmark launched on 2026-03-25. At launch, frontier AI scored under 1% while humans solved 100% of the environments. A 30-day preview found these environments are "easy (even fun) for humans, but hard for AI" — [arXiv 2603.24621](https://arxiv.org/html/2603.24621); [ARC Prize preview blog](https://arcprize.org/blog/arc-agi-3-preview-30-day-learnings); [DataCamp](https://datacamp.com/blog/arc-agi-3).
- Late-2026 ARC-AGI-3 status is CONFLICTING and UNVERIFIED. The leaderboard page shows 72.6% (Tufa Labs, standard track, 2026-12-04) and 100% (GPT-6.2 Astra via a "provider adapter", $29.5K) — [arcprize.org/leaderboard](https://arcprize.org/leaderboard). A search summary of arcprize.org/results instead says the top entry is 30.16% (Claude Opus 5, July 2026) — [arcprize.org/results](https://arcprize.org/results). Tufa Labs won ARC-AGI-3 Milestone Prize #1 (period ending June 30) — [ARC Prize blog](https://arcprize.org/blog/arc-prize-2026-milestone-1). Epoch AI rates ARC-AGI-3 "Flawed" because its score mixes task completion with efficiency — [Epoch AI](https://epoch.ai/benchmarks/arc-agi-3/review).

### Inferences
- **Catalog entry: free-form chat Turing test.** Evidence: none that it works. With a persona prompt, AI beats humans. Measurement: a chat UI. Attacks: GPT-4.5 persona, 73% (VERIFIED). Plausibility: **Low**.
- **Catalog entry: "say something weird / jailbreak" interrogation.** This was the most accurate strategy in Jones & Bergen 2025, but it was rarely used. It is a fun gamified mechanic, for example "you get one weird message to unmask the bot", but persona-hardened models can be instructed to resist it. Plausibility: **Low to Medium** (good for demos, weak as security).
- **Catalog entry: static visual CAPTCHA.** Broken (VERIFIED). Plausibility: **Low**.
- **Catalog entry: ARC-style abstract puzzles.** Each new version gives roughly a 12–18-month window, and novel interactive games (ARC-AGI-3 style) last longest. They also cost humans minutes of effort. A hackathon could generate fresh mini-games per session so no model has trained on them, combined with a time budget. Plausibility: **Medium in the short term, Low against the 2080 framing**.
- **Catalog entry: inverse CAPTCHA (superhuman speed or accuracy flags a bot).** One-directional: it can catch a careless bot, but a bot that sandbags by adding delays and errors passes. Useful as a negative filter ("reject if too perfect or too fast"), not as proof of humanity. Plausibility: **Medium as a component**.
- The persona prompt deliberately added slang, typos and feigned ignorance. So "human imperfection" in text is also imitable, and the Human or Not heuristics (typos mean human, politeness means AI) are exactly what persona prompts exploit.

### Gaps
- I could not confirm the PNAS venue of Jones & Bergen 2025.
- The current official ARC-AGI-3 and ARC-AGI-2 top scores conflict between pages, and the model names could not be cross-checked.
- I found no peer-reviewed security evaluation of inverse CAPTCHAs.

---

## 2. Embodiment and the physical world (challenge-response, sensor fusion, real-time deepfakes, virtual cameras, robots)

### Takeaway
Liveness checks based on randomized physical actions (occlude your face with your hand, turn your head, change the lighting, move the phone) are the best-studied way to make an attacker render novel content in real time. The main attack is not fooling the camera but bypassing it: virtual-camera injection of real-time face swaps fooled a bank-grade liveness check in a 2025 MITRE ATLAS case. Signals that compare two independent sensor streams, such as phone motion against head pose in the video, or flash timing against reflections on the face, raise the bar the most.

### Cited Findings
- GOTCHA (Mittal, Hegde, Memon; arXiv 2022, reported as accepted to IEEE EuroS&P 2024) is a challenge-response defense for live video calls. It asks users to change face occlusion, expression, view angle and ambient lighting, plus passive challenges that manipulate the webcam feed. Dataset: 56,247 videos from 47 users performing 8 challenges — [arXiv 2210.06186](https://arxiv.org/html/2210.06186v4).
- Hand and object occlusion challenges produce artifacts in face-manipulation video (2025) — [arXiv 2506.16497](https://web3.arxiv.org/pdf/2506.16497). A 2026 student project (Brno University of Technology) combines passive analysis with random 10-second challenges, including hand occlusion, built on MediaPipe. It is preliminary and reports no accuracy figures — [poster](https://excel.fit.vutbr.cz/submissions/2026/073/73_poster.pdf).
- Real-time deepfake fraud in practice: in the Arup case (Hong Kong, 2024), an employee transferred about US$25.6M after a multi-person video call in which every other participant was AI-generated from public footage — [Fortune](https://fortune.com/europe/2024/05/17/arup-deepfake-fraud-scam-victim-hong-kong-25-million-cfo/); [CFO Dive](https://www.cfodive.com/news/scammers-siphon-25m-from-engineering-firm-arup-via-ai-deepfake-cfo/716501/). VERIFIED.
- Virtual-camera injection: in a MITRE ATLAS case study (December 2025, built by iProov's red team), face-swap video was routed through a virtual camera app on Android. A remote KYC system accepted the feed and the liveness check did not flag it. The case points to CEN 18099 as the testing standard for liveness and injection resistance — [SecurityBrief](https://securitybrief.co.uk/story/mitre-flags-deepfake-kyc-threat-using-face-swap-tools). The WEF (2026) describes a three-step chain: forged ID documents, then face swap, then camera-injection tools — [WEF report](https://reports.weforum.org/docs/WEF_Unmasking_Cybercrime_Strengthening_Digital_Identity_Verification_against_Deepfakes_2026.pdf). Entrust and the Biometrics Institute call injection the main route for deepfakes into biometric systems — [Entrust report](https://www.entrust.com/sites/default/files/documentation/reports/entrust-biometrics-institute-concepts-and-solutions-report.pdf). VERIFIED (3 sources, though vendor-heavy). Growth figures such as "+783%" and "+2,665%" come only from secondary blogs: UNVERIFIED.
- Sensor fusion: FaceLive (Singapore Management University) checks whether phone motion from the accelerometer and gyroscope matches head-pose changes in the front-camera video, to catch media-based face forgery. Year not established in my sources — [core.ac.uk PDF](https://core.ac.uk/download/35456551.pdf).
- Screen as a light source: Aurora Guard and Face Flashing flash a random color or light sequence on the screen and verify the reflections on the face. FaceRevelio uses screen illumination to reconstruct the face's 3D surface — [Aurora Guard arXiv 1902.10311](https://arxiv.org/pdf/1902.10311); [Face Flashing arXiv 1801.01949](https://arxiv.org/pdf/1801.01949); [Purdue FaceRevelio](https://www.cs.purdue.edu/stories/fukkarh_mobicom.html).
- IMU-only passive liveness (A-Live, Aerendir Mobile, arXiv June 2026) classifies phone accelerometer and gyroscope micro-motion as live or spoof. It claims a false-accept rate of 0–0.015% and a false-reject rate of 0.3–0.4% across 101 device models, and 0% success for a programmable motorized "micro-motion" rig. Spoofs were cloud device farms and that rig; replay and injection were not tested. This is a vendor paper with proprietary features — [arXiv 2606.05126](https://arxiv.org/html/2606.05126v1). Robustness is UNVERIFIED independently.

### Inferences
- **Catalog entry: random physical-action challenge** ("put your left hand over your right eye now", "hold up 3 fingers", "turn off the light", "show something red").
  - Evidence: GOTCHA and occlusion-artifact papers.
  - Measurement: webcam plus MediaPipe Hands/FaceMesh in the browser.
  - Attacks: real-time face swaps (Arup) and virtual-camera injection (MITRE case). Diffusion-based real-time avatars keep improving.
  - Plausibility: **Medium**. Strong for a demo, and its weakness is clear to explain.
- **Catalog entry: two-channel physical consistency** (phone IMU motion against video head pose and background parallax; screen flash color sequence against facial reflection, with tight timing).
  - Evidence: FaceLive, Aurora Guard, Face Flashing.
  - Measurement: phone browser (DeviceMotion API plus getUserMedia), or a laptop screen flashing random colors.
  - Attacks: an injected stream must simulate both channels consistently and with low latency. A real robot holding a real phone in front of a real human-like mask defeats it in principle, but that costs far more.
  - Plausibility: **High** (best "strong argument" in this area).
- **Catalog entry: environment challenge** ("show today's newspaper", "show the view out your window", "tap the phone on the table twice and we will hear and feel it"). Multimodal consistency between audio thump, accelerometer spike and video frame is cheap to check.
  - Attacks: a generative model would have to synthesize audio, IMU and video jointly in real time. I found no paper demonstrating that, so this is UNVERIFIED as broken.
  - Plausibility: **Medium to High**.
- The 2080 framing fits: an AI that imitates human behavior still has to inject into a sensor pipeline or own a physical body. Arguments should be about cost and latency of faking physics, not impossibility.

### Gaps
- I found no published attack that jointly spoofs IMU, camera and audio in real time. Absence of evidence, not proof of security.
- I found no data on how often current KYC vendors detect virtual cameras.
- I did not research humanoid-robot "proof of physical presence" attacks.

---

## 3. Sensorimotor quirks (reaction times, Fitts' law, tremor, mouse and keystroke dynamics, gaze and pupil, rPPG heartbeat, blinks)

### Takeaway
Fine motor and physiological signals separate humans from naive bots and from current LLM browser agents, which barely move the mouse. But each signal has a forgery path once the attacker samples from human distributions or puts a human in the loop. In 2025, high-quality deepfakes were shown to carry a plausible heartbeat (rPPG). In 2026, keystroke-timing forgery evaded detectors 99.8% of the time. The most defensible variants are stimulus-locked ones, where the signal must be a response to an unpredictable stimulus within human latency limits: the pupil constricting after a screen flash, gaze following a randomly jumping dot.

### Cited Findings
**rPPG (heartbeat from webcam)**
- "High-quality deepfakes have a heart!" (Fraunhofer HHI and Humboldt University Berlin, Frontiers in Imaging, 30 April 2025): current deepfakes carry over the rPPG pulse of the driving video, so they show valid heart rates. Detectors relying on a global pulse fail. Real faces still differ in spatially and temporally local blood-flow patterns — [Frontiers](https://www.frontiersin.org/articles/10.3389/fimag.2025.1504551/full); [Fraunhofer HHI press](https://www.hhi.fraunhofer.de/en/press/news/2025/deepfakes-now-have-a-heartbeat-challenging-current-detection-methods.html); [PopSci](https://www.popsci.com/technology/deepfakes-undetectable-heartbeats/). VERIFIED.
- PulseGuard (2026 preprint): an rPPG-only talking-face deepfake detector reached AUC 0.806 overall, ranging from 0.985 for Real3DPortrait (no coherent rPPG) down to 0.690 for IP-LAP, whose rPPG is physiologically plausible — [arXiv 2607.21776](https://arxiv.org/pdf/2607.21776).
- An IEEE Access 2025 review covers rPPG-based deepfake detection. Known weaknesses: high-quality replays carry real rPPG, and detectors may rely on non-physiological cues such as background noise — [DOAJ IEEE Access](https://doaj.org/article/fa1b42bebd3c4ca69dd5b025a4517855); [arXiv 2112.14796](https://arxiv.org/pdf/2112.14796).

**Pupil and gaze ("iris analysis")**
- Pupillary light reflex (PLR) liveness: patents describe flashing the phone's flash or screen with randomized timing and classifying live or not from the pupil response. A stated limitation in the literature is that classic pupil dynamics need large light changes, starting from darkness — [USPTO 10305908](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/10305908); [Springer chapter on stimulated PLR](https://doi.org/10.1007/978-3-319-92627-8_7). I found no peer-reviewed evaluation of PLR liveness on commodity smartphone front cameras.
- Dual-stream gaze plus PLR challenge-response (arXiv July 2026, simulation only): generative deepfakes become detectable once rendering latency exceeds about 75 ms, and multi-round challenges push AUC to 0.997 or higher. Results are Monte Carlo simulations on latency distributions taken from the literature, not real recordings — [arXiv 2607.09883](https://arxiv.org/abs/2607.09883).
- Webcam gaze-following liveness: users track a moving target and impostor tests included photos, masks and replays — [Springer 2016](https://link.springer.com/article/10.1007/s10044-016-0587-2). Reflexive eye-movement authentication with a dedicated tracker: equal error rate 6.3%, about 5 seconds per login — [Oxford](https://www.cs.ox.ac.uk/files/9240/gazechallenge.pdf). Point-of-gaze estimation has been used to detect deepfakes in one-on-one video calls — [arXiv 2509.25503](https://arxiv.org/html/2509.25503v1).

**Tremor and motion**
- Physiological tremor is 8–12 Hz and usually invisible to the person. Linear accelerometers can detect whether a device is held in a hand — [LLNL handout](https://st.llnl.gov/sites/default/files/inline-files/09%20Physiological%20Tremors-Fall%202024.docx); [Strachan & Murray-Smith 2004](https://www.dcs.gla.ac.uk/~rod/publications/StrMur04.pdf).
- Tremor features identified 17 people at 76% accuracy, so it is not a unique identifier. Tremor amplitude varies with caffeine, stress and fatigue. A phone in a pocket picks up tremor from the leg (false positives) — [arXiv 1606.06840](https://www.arxiv.org/pdf/1606.06840); [USPTO 9973614](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/9973614).
- A-Live (above) claims motorized rigs fail against IMU micro-motion classification — [arXiv 2606.05126](https://arxiv.org/html/2606.05126v1). Single vendor source, UNVERIFIED.

**Mouse and agents**
- FP-Agent (arXiv 2605.01247): a behavioral classifier including mouse features detected all 7 tested AI browsing agents, while Cloudflare flagged 1 — [arXiv 2605.01247](https://arxiv.org/html/2605.01247v1).
- Akamai (2026): more than 98% of requests from autonomous AI browser agents contain little or no mouse movement. Their detector was trained on about 3.5M mouse sequences — [Akamai blog](https://www.akamai.com/blog/security-research/2026/aug/identifying-agentic-automation-behavioral-telemetry).
- LLM agents show a "pause-think-act" rhythm distinct from scripted bots — [arXiv 2607.26935](https://arxiv.org/pdf/2607.26935). Stealth and anti-detection tooling often makes agents more detectable, not less — [arXiv 2606.30119](https://arxiv.org/abs/2606.30119).
- These are snippet-level findings; I did not read the full papers except FP-Agent's abstract.

**Keystrokes**
- Condrey (arXiv 2601.17280, January 2026): timing-forgery attacks (sampling from human histograms, statistical impersonation, LSTM generation) and "copy-type" attacks (a human retypes LLM text) evaded 5 keystroke classifiers at least 99.8% of the time, on 13,000 sessions from the SBU corpus. Quote: "These systems confirm a human operated the keyboard, but not whether that human originated the text" — [arXiv 2601.17280](https://arxiv.org/abs/2601.17280).
- Earlier: a conditional GAN generated keystroke patterns that fooled keystroke authentication — [arXiv 2212.08445](https://arxiv.org/pdf/2212.08445). BeCAPTCHA-Type uses synthetic keystrokes from models of 100,000 subjects to train bot detectors — [CVPRW 2023](https://openaccess.thecvf.com/content/CVPR2023W/Biometrics/papers/DeAlcala_BeCAPTCHA-Type_Biometric_Keystroke_Data_Generation_for_Improved_Bot_Detection_CVPRW_2023_paper.pdf). Forgeability is VERIFIED (2 independent papers, 2022 and 2026).

**Human behavior simulators**
- Centaur (Binz et al., Nature, August 2025): an LLM fine-tuned on Psych-101 (more than 60,000 participants, more than 10 million choices, 160 experiments). It predicts held-out human behavior better than existing cognitive models in almost every experiment, including new cover stories and domains — [PubMed](https://pubmed.ncbi.nlm.nih.gov/40604288/); [PMC](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12390832/). I could not confirm whether it models reaction times.

### Inferences
- **Catalog entry: reaction-time distribution** (ex-Gaussian shape, Fitts' law movement-time slope, post-error slowing).
  - Evidence: textbook psychophysics (not re-sourced here). Current agents produce little mouse data (Akamai).
  - Attack: sampling from human distributions, as keystroke timing forgery shows.
  - Plausibility: **Low to Medium** alone, useful as one feature.
- **Catalog entry: physiological tremor via phone accelerometer.**
  - Measurement: DeviceMotionEvent at about 60–100 Hz in a mobile browser; look for 8–12 Hz power while holding the phone.
  - Attacks: a motorized rig (A-Live claims it fails, UNVERIFIED), replaying recorded IMU traces through an emulator, or a phone held by any living human (human farms).
  - Plausibility: **Medium**. Good hackathon demo; weak against human farms.
- **Catalog entry: pupillary light reflex on random screen flashes** (the flyer's "iris analysis" hint).
  - Measurement: front camera at 30–60 fps with MediaPipe iris landmarks. Flash the screen white at a random moment and expect pupil constriction to start about 200–500 ms later. That latency is standard physiology, not sourced here: VERIFY before pitching.
  - Attacks: real-time deepfakes would need to render physiologically correct pupil dynamics with low latency (simulation suggests above 75 ms of lag is detectable), plus camera injection.
  - Practical issues: webcam resolution, ambient light, dark irises.
  - Plausibility: **Medium to High as a pitch, Medium as a working build**. A good "strong argument" story: it is involuntary, it locks onto an unpredictable stimulus, and it is cheap.
- **Catalog entry: gaze-follow saccade challenge** (a dot jumps to random positions; measure saccade latency of about 150–250 ms, which is unsourced textbook physiology, plus gaze-landing accuracy).
  - Measurement: WebGazer.js or MediaPipe.
  - Attacks: rendering latency, injection.
  - Plausibility: **Medium**.
- **Catalog entry: rPPG heartbeat.** Global pulse is BROKEN (VERIFIED 2025). Spatially local blood-flow coherence is still a research signal. A stronger version is challenge-locked: ask the user to do 10 squats or hold their breath and verify that heart rate rises with realistic dynamics.
  - Plausibility: global pulse **Low**; challenge-induced heart-rate change **Medium** (UNVERIFIED in the literature; I found no paper).
- **Catalog entry: blink patterns.** I did not find 2024–2026 sources; the older idea of deepfakes not blinking is widely considered fixed. Plausibility: **Low** (UNVERIFIED).
- **Catalog entry: keystroke dynamics.** Forgeable and does not prove authorship (VERIFIED). Plausibility: **Low**.

### Gaps
- I found no peer-reviewed PLR liveness study on commodity webcams.
- The gaze-latency deepfake study is simulation-only.
- I found no 2024–2026 blink-detection paper.
- I found no paper on challenge-induced heart-rate dynamics as liveness.
- Exact latency values for PLR and saccades were not sourced in this session.

---

## 4. Cognitive "flaws": illusions, Stroop, change blindness, biases, typos

### Takeaway
Optical illusions are currently the best-evidenced perceptual gap. Humans "see" the illusion, while VLMs either fail to perceive it or answer from memorized knowledge of famous illusions. IllusionCAPTCHA reports 0% AI success, but it tested only two models, with no independent attack found. Cognitive biases are a poor signal: LLMs reproduce anchoring and decoy effects, and Centaur (Nature 2025) predicts human choice behavior across 160 experiments.

### Cited Findings
- IllusionCAPTCHA (UNSW, arXiv 2502.05461, 2025): ControlNet "illusion diffusion" images blend a hidden base image into a scene. Users pick from 4 options, one of which is a long, detailed "trap" description that exploits LLMs' preference for verbose answers. Results:
  - 86.95% of 23 human participants passed on the first try.
  - GPT-4o and Gemini 1.5 Pro identified the illusion 0% of the time, zero-shot or with chain-of-thought, and fell for the trap 100% of the time.
  - Limitations: tiny samples, cultural and age differences, only 2 models — [arXiv 2502.05461](https://arxiv.org/html/2502.05461v2); [PetaPixel](https://petapixel.com/2025/02/25/this-ai-generated-optical-illusion-test-could-replace-captchas).
  - "Broken?": I found no attack paper. UNVERIFIED either way. Note that its defense partly relies on a length bias that newer models could avoid.
- IllusionVQA (2024): state-of-the-art VLMs locate ordinary objects accurately but struggle with optical illusions, and fail even with few-shot examples. They are "susceptible to certain optical illusions, similar to humans" — [arXiv 2403.15952](https://arxiv.org/html/2403.15952v3).
- HC-Bench (June 2025): on 112 images with hidden content, leading VLMs scored near zero (0–5.36%) even with explicit prompting — [arXiv 2506.02803](https://arxiv.org/abs/2506.02803v1). IllusionBench (2025): VLMs struggle with illusions, especially real-world ones — [arXiv 2501.00848](https://arxiv.org/html/2501.00848v1). VIA-Bench (2026): chain-of-thought often lowers accuracy on illusions and anomalies — [arXiv 2602.01816](https://arxiv.org/html/2602.01816v1).
- LVLMs' answers about illusions may rest on prior knowledge of the illusion rather than visual perception — [arXiv 2506.05765](https://arxiv.org/html/2506.05765v2). "Illusions in Humans and AI" (August 2025): perception aligns in some cases and diverges in others — [arXiv 2508.12422](https://arxiv.org/html/2508.12422v1).
- Anchoring: LLM answers shift with anchor size, and chain-of-thought, reflection and "ignore the anchor" instructions do not remove the effect — [arXiv 2412.06593](https://arxiv.org/abs/2412.06593); [Springer 2025](https://link.springer.com/article/10.1007/s42001-025-00435-2).
- Decoy, certainty and belief bias appear across GPT-3, Mistral and T5. Instruction tuning introduces or amplifies such biases (TACL 2024) — [TACL](https://aclanthology.org/2024.tacl-1.43.pdf). GPT-3.5 and GPT-4 show the decoy effect in hiring decisions — [arXiv 2409.15299](https://arxiv.org/html/2409.15299v1). Earlier work found GPT biases do not mirror human patterns exactly — [arXiv 2410.15413](https://arxiv.org/html/2410.15413v1).
- Centaur (Nature 2025) predicts human trial-by-trial choices in 160 psychology experiments — [PubMed](https://pubmed.ncbi.nlm.nih.gov/40604288/).
- Typos and slang were the main "human" tells in Human or Not — [AI21](https://www.ai21.com/blog/human-or-not-results). The GPT-4.5 persona prompt imitated these — [arXiv 2503.23674](https://arxiv.org/html/2503.23674).

### Inferences
- **Catalog entry: illusion perception** (ask "which line looks longer?" or "what do you see from far away?", where the right answer is the human percept, not the physical truth).
  - Evidence: IllusionCAPTCHA, IllusionVQA, HC-Bench.
  - Measurement: a browser quiz with freshly generated illusion images (illusion diffusion, or procedurally rendered Müller-Lyer, Ebbinghaus or motion illusions with randomized parameters, so models cannot rely on memorized famous illusions).
  - Attacks: future VLMs trained on illusion data; a model could learn to report the human percept. Text-only "knowledge" of illusions already exists.
  - Plausibility: **Medium** (strongest pure-software signal today, but likely temporary). Motion and temporal illusions such as the phi phenomenon and motion aftereffect are underexplored for AI and could be a novel angle (UNVERIFIED; no source found).
- **Catalog entry: Stroop, change blindness, inattentional blindness.** These rest on timing and attention limits. An AI can simulate the human error pattern if it knows the task (Centaur-style), so they are imitable. Plausibility: **Low** alone; possibly useful as a timing feature fused with webcam gaze.
- **Catalog entry: cognitive bias tests.** LLMs show the same biases. Plausibility: **Low**.
- **Catalog entry: typos and imperfection.** Imitable by persona prompts. Plausibility: **Low**.

### Gaps
- I found no Stroop-on-LLM paper or change-blindness-on-VLM paper in this session.
- I found no independent attack on IllusionCAPTCHA.
- I found no study of motion or temporal illusions in VLMs.

---

## 5. Empathy and emotion (empathetic responses, micro-expressions, laughter, voice prosody)

### Takeaway
An "empathetic response" test in text is backwards. Blind raters judge AI empathy as more compassionate than even trained crisis responders. People value empathy more only when they believe a human wrote it: the label, not the text. Voice clones made from about 4 minutes of audio are indistinguishable from the real speaker. Empathy can still work as a signal if it is reframed as live, embodied and reciprocal (spontaneous facial mimicry, physiological synchrony between two people, contagious laughter), but I found no 2024–2026 studies validating those as human-vs-AI detectors.

### Cited Findings
- Ovsyannikova, Oldemburgo de Mello & Inzlicht (Communications Psychology, January 2025; 4 preregistered experiments, N≈556):
  - Third-party raters judged AI responses as more compassionate than human responses, including from expert crisis responders. They were rated about 16% more compassionate and preferred about 68% of the time against trained responders.
  - The AI advantage persisted even when raters knew which responses were AI.
  - Sources: [PMC](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11723910/); [U of Toronto](https://www.utoronto.ca/news/chatgpt-perceived-be-more-empathetic-human-crisis-responders-study); [Live Science](https://www.livescience.com/technology/artificial-intelligence/people-find-ai-more-compassionate-than-mental-health-experts-study-finds-what-could-this-mean-for-future-counseling). The 16% and 68% figures come from press coverage.
- Rubin, Perry et al. (Nature Human Behaviour, November 2025; 9 studies, more than 6,000 participants; DOI 10.1038/s41562-025-02247-w):
  - Identical LLM-written responses were rated more empathic, more supportive and more emotionally satisfying when labeled as human. Perceived empathy dropped even when a human was believed to be AI-assisted.
  - The effect was strongest for emotional sharing and care, and almost absent for cognitive empathy.
  - People chose human interaction for emotional support.
  - Sources: [HUJI](https://en.psychology.huji.ac.il/news/comparing-value-perceived-humanversus-ai-generated-empathy); [EurekAlert](https://www.eurekalert.org/news-releases/1088883).
- Penn State's Q&A describes an "AI empathy choice paradox": people rate AI empathy higher yet prefer human empathy — [PSU](https://www.psu.edu/news/research/story/qa-why-do-people-prefer-human-empathy-despite-rating-ai-empathy-higher).
- Voice: Lavan et al. (PLOS ONE, September 2025; QMUL) tested 80 voices. Listeners could not reliably tell voice clones (made with commercial tools from about 4 minutes of speech) from the real speakers. Generic from-scratch AI voices were easier to spot. Some AI voices were rated more dominant or trustworthy. There was no "hyperrealism" effect — [QMUL](https://www.qmul.ac.uk/news/latest-news/2025/science-and-engineering/se/ai-generated-voices-now-indistinguishable-from-real-human-voices.html); [PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC12459763/); [The Register](https://www.theregister.com/2025/10/09/voice_clone_detection_study/). VERIFIED.
- In Jones & Bergen 2025, probing social and emotional qualities was the second most common interrogator strategy (50%) yet did not stop GPT-4.5-PERSONA from winning 73% — [arXiv 2503.23674](https://arxiv.org/html/2503.23674).

### Inferences
- **Catalog entry: text empathetic-response test.** BROKEN by design: AI outscores humans (VERIFIED, 2 papers). If anything, an overly polished, validating, comprehensive response is weak evidence of AI. Plausibility: **Low**.
- **Catalog entry: involuntary emotional response to a stimulus.**
  - Show a random surprising, funny or disgusting clip and measure facial reaction onset latency and pupil dilation on arousal via webcam (MediaPipe blendshapes).
  - Humans react involuntarily within a fraction of a second. A deepfake would need to choose and render an appropriate reaction in real time.
  - Attacks: real-time avatars driven by a human operator (a human farm), or an AI-driven avatar with added latency.
  - Plausibility: **Medium** (no direct literature found: UNVERIFIED).
- **Catalog entry: interpersonal synchrony / "empathy handshake".** Two people on a call; the app measures mimicry (smile contagion), turn-taking and laughter synchrony. It ties into the social-vouching model in section 6. Plausibility: **Medium** as a concept; no validation found.
- **Catalog entry: voice prosody.** Clones are already indistinguishable to listeners (VERIFIED). Plausibility: **Low** unless challenge-locked: for example, read a random phrase while the phone is shaken, so the voice wobbles and the IMU spikes line up.
- A pitch line for the flyer's "empathetic response?": the research says machines out-empathize humans in text, but people still want empathy from a human. So the human signal is not the quality of empathy but its embodied, involuntary, reciprocal nature.

### Gaps
- I found no 2024–2026 papers on spontaneous micro-expressions or laughter as human-vs-AI signals, nor on real-time avatars' emotional reaction latency.
- I did not fetch the full Ovsyannikova paper, so the 16% and 68% figures rely on press coverage.

---

## 6. Lived and local context, time, memory, costly signals, social vouching, proof-of-human-work

### Takeaway
Context and knowledge questions fail because agents are internet-connected; asking about current events did not help in Human or Not. Proof-of-personhood systems sidestep behavior altogether and rely on uniqueness (World ID's iris Orb) or a social graph (BrightID web of trust). Their known failure mode is humans renting out or selling their personhood: iris scans were sold for as little as $30 in 2023. Time-cost "proof of human work" (Blocki & Zhou, 2016) makes Sybil attacks expensive but depends on puzzles AI cannot solve, which section 1 shows are short-lived.

### Cited Findings
- Human or Not: questions about current events failed because the bots had internet access — [AI21](https://www.ai21.com/blog/human-or-not-results). In Jones & Bergen 2025, situational awareness was used in 13% of games, and asking about the weather was among the least effective strategies — [arXiv 2503.23674](https://arxiv.org/html/2503.23674).
- Personhood credentials let people demonstrate to services that they are a person "without revealing anything further" — [arXiv 2408.07892](https://arxiv.org/pdf/2408.07892v2). A 2025 human-centered design study of personhood credentials cites World ID's Orb iris scanner — [arXiv 2502.16375](https://arxiv.org/html/2502.16375v1). A 2026 landscape survey covers the sector — [Tech Policy Press](https://techpolicy.press/a-landscape-survey-of-private-digital-credentials).
- BrightID is a web of trust built from social connections plus trusted seed identities, and "remains to be proved in the presence of multiple attack vectors" — [arXiv 2008.05300](https://arxiv.org/pdf/2008.05300); [Frontiers in Blockchain](https://www.frontiersin.org/articles/10.3389/fbloc.2020.590171).
- Worldcoin black market (2023): iris-verified World IDs bought for as little as $30 from people in Cambodia and Africa. Worldcoin said it was "a few hundred instances" and that its countermeasures cannot fully prevent collusion — [Gizmodo](https://gizmodo.com/worldcoin-black-market-iris-data-identity-orb-1850454037); [The Block](https://www.theblock.co/post/231433/worldcoin-iris-black-market). VERIFIED (2023, 2 sources); I found no 2024–2026 updates.
- Proof of human work (Blocki & Zhou, TCC 2016): puzzles that a computer can verify but cannot solve without human help, used to build "HumanCoin" — [IACR ePrint 2016/145](https://eprint.iacr.org/2016/145). MiftyCoin uses tile puzzles generated from block hashes — [arXiv 2211.14444](https://arxiv.org/pdf/2211.14444).

### Inferences
- **Catalog entry: local and present knowledge.** Variants: "what's written on the whiteboard in room X right now", or "what song is playing at the hackathon venue", verified against other attendees.
  - Works only if the knowledge is ephemeral, local and not online. It doubles as a co-presence protocol: two nearby phones verify each other with ultrasound chirps, BLE or bumping together.
  - Attacks: a human accomplice relays the answer.
  - Plausibility: **Medium to High** in an event setting, Low globally.
- **Catalog entry: social vouching / web of trust** ("3 verified humans who physically met you vouch for you", BrightID style).
  - Attacks: Sybil clusters and bought vouches.
  - Plausibility: **High** as a system concept, and buildable in 24 hours as an in-person QR-handshake vouching graph combined with any liveness check from sections 2–3.
- **Catalog entry: costly signal / time.** Proof-of-human-work requires a task only humans can do, which is eroding. A pure time cost (for example, a 30-second physical task) rate-limits bots but does not exclude them. Plausibility: **Medium as a rate limiter**.
- **Catalog entry: uniqueness biometric (iris, World-style).** This is the strongest real-world "one human, one ID" approach, but needs special hardware, and personhood can be sold (VERIFIED). A hackathon variant: webcam iris liveness (PLR, section 3) for liveness only, not uniqueness. Plausibility: **Medium**.
- Key framing for the 2080 theme: when behavior can be perfectly imitated, the defensible signals are (a) physical causality in real time with low latency and multiple sensors, (b) scarcity and uniqueness (one body, one ID) and (c) social attestation by other verified humans. None of these depends on AI being "dumb."

### Gaps
- I did not find 2024–2026 quantitative data on World ID fraud or BrightID Sybil attacks.
- I found no studies on "local knowledge" verification protocols.

---

## 7. Creativity, humor, intuition, and a cross-cutting ranking

### Takeaway
People cannot reliably tell AI creative output from human output, and often prefer the AI. This holds for poetry (46.6% accuracy, below chance), jokes (about 70% rated ChatGPT's jokes funnier), images (about 54% accuracy) and voices. On divergent-thinking tests, LLMs beat the average human, but the most creative humans still beat LLMs. Creativity is therefore not a usable human signal for ordinary users.

### Cited Findings
- Porter & Machery (Scientific Reports, November 2024; 1,634 participants in study 1): non-experts identified AI poems with 46.6% accuracy, below chance. AI poems were more often judged human and were rated higher on rhythm and beauty. Being told a poem was AI-written lowered its rating — [PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11564748); [PsyPost](https://www.psypost.org/people-cannot-tell-ai-generated-from-human-written-poetry-and-they-like-ai-poetry-more/). Critique: the AI poems imitated specific poets' styles, and some claims overreach — [Davis, NYU](https://cs.nyu.edu/~davise/papers/GPT-Poetry.pdf).
- Gorenz & Schwarz (PLOS ONE, July 2024): about 70% of raters found ChatGPT-3.5's jokes funnier than laypeople's. ChatGPT beat 73% of human producers on acronyms, 63% on fill-in-the-blank and 87% on roasts. Its satirical headlines rated 2.37 against 2.49 for The Onion's writers — [PMC](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11221738/); [USC](https://today.usc.edu/ai-jokes-chatgpt-humor-study/). VERIFIED.
- Images: about 54% human accuracy at spotting AI images, close to chance for fast decisions and improving with viewing time (arXiv December 2025) — [arXiv 2512.22236](https://arxiv.org/html/2512.22236v1). Kamali & Groh (CHI 2025): diffusion images can be indistinguishable from photos but often contain revealing artifacts — [arXiv 2502.11989](https://arxiv.org/html/2502.11989v1); [Microsoft Research](https://www.microsoft.com/en-us/research/?p=1157417).
- Divergent thinking:
  - Hubert, Awa & Zabelina (Scientific Reports, 2024; N=151): GPT-4 scored higher than humans on the Alternative Uses, Consequences and Divergent Associations tasks — [Scientific Reports](https://www.nature.com/articles/s41598-024-53303-w.pdf).
  - Koivisto & Grassini (Scientific Reports, 2023): the average chatbot beat the average human on Alternate Uses, but the best humans beat the best chatbot — [PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC10502005/).
  - Bellemare-Pepin et al. (Université de Montréal): LLMs beat average humans on the Divergent Association Task, but the top 25% of humans beat LLMs — [U of Toronto news](https://www.utoronto.ca/news/ai-more-creative-most-not-all-humans-study).
  - Haase & Hanel (2025 preprint): LLM creativity scores showed no improvement over 18–24 months, though some outputs reached the top 10% of human benchmarks — [arXiv 2504.12320](https://arxiv.org/pdf/2504.12320).

### Inferences
- **Catalog entry: creativity, humor and art tests.** Broken for average users (VERIFIED across poetry, jokes and images). Plausibility: **Low**. A possible inverse twist: LLM outputs cluster, so many bots answering the same prompt give similar "creative" answers. Detecting a crowd of bots through low diversity across sessions is a population-level signal, not an individual one (UNVERIFIED as a published method).

#### Cross-cutting ranking of the signal catalog (my synthesis for the hackathon)
| Signal | Laptop or phone measurement | Broken? (status) | Plausibility |
|---|---|---|---|
| Multi-sensor physical consistency (IMU against video parallax; screen flash against face reflection; tap thump: audio + IMU + video) | Phone browser DeviceMotion + camera + mic; laptop screen flash | No joint real-time spoof found (UNVERIFIED); single-channel camera injection is VERIFIED broken | **High** |
| Social vouching graph + in-person handshake | QR or NFC/BLE between phones | Sybil and bought identities (VERIFIED for World ID 2023) | **High** (as a system layer) |
| Pupillary light reflex on random flash ("iris analysis") | Front camera + screen flash + MediaPipe iris | No real-world attack found; deepfake latency above 75 ms is detectable in simulation only | **Medium–High** |
| Random physical action challenge (hand occlusion, gestures, objects) | Webcam + MediaPipe | Real-time face swap + virtual camera (VERIFIED) | **Medium** |
| Illusion perception (procedurally generated, randomized) | Browser quiz | Not yet (UNVERIFIED); likely temporary | **Medium** |
| Gaze-follow saccade latency | WebGazer / MediaPipe | Simulation only | **Medium** |
| Phone tremor 8–12 Hz / IMU micro-motion | DeviceMotion API | Vendor claims rigs fail (UNVERIFIED); human farms pass | **Medium** |
| Involuntary emotional reaction latency to a surprise clip | Webcam blendshapes | No literature found | **Medium** (speculative) |
| Novel interactive puzzles (ARC-AGI-3 style) | Browser game | ARC-AGI-2 near-solved by 2026; ARC-AGI-3 scores conflicting | **Medium short-term / Low long-term** |
| Inverse CAPTCHA (superhuman speed flags AI) | Browser | AI can sandbag | **Medium as a negative filter only** |
| rPPG global heartbeat | Webcam | VERIFIED broken (2025) | **Low** (challenge-induced heart-rate change: Medium, untested) |
| Mouse dynamics / reaction-time distributions | Browser events | Catches current agents; forgeable in principle | **Low–Medium** |
| Keystroke dynamics | Browser events | VERIFIED forgeable (2022, 2026) | **Low** |
| Chat Turing test / empathy text / creativity / humor | Chat UI | VERIFIED broken | **Low** |

- Overall inference: no single signal survives the 2080 premise. The strongest argument combines (1) a stimulus that is unpredictable and generated server-side, (2) an involuntary physiological response that must arrive within human latency limits, (3) captured through two or more independent physical sensors that must agree, and (4) anchored in a social graph of other verified humans. The pitch: "AI can imitate behavior, but it can't cheaply fake physics, physiology and other people all at once, in real time."
- Residual attack against everything: a real human paid to operate the session (human farms or relays). Social vouching and uniqueness constraints are the only countermeasures found.

### Gaps
- I found no 2024–2026 studies on music or intuition specifically.
- I found no published method for population-level diversity detection of AI creative outputs.
- Plausibility ratings are my judgment, not empirical scores.
