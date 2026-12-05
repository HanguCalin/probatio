# Prior hackathon projects, startups, games and art on "prove you're human / human vs AI / CAPTCHA replacement / proof of personhood / AI detection" (2023-2026)

Method note: Devpost and ETHGlobal project pages returned HTTP 403 to the fetch tool, and scripted access to Devpost search was not allowed in this session. Hackathon findings below therefore come mostly from search-engine snippets of devpost.com, devfolio.co and ethglobal.com pages, not from reading the full pages. Prize claims on Devpost are self-reported by teams. Anything resting on one snippet or one source is marked UNVERIFIED. Research date: 2026-12-05.

## 1. Hackathon galleries (Devpost, ETHGlobal, Devfolio, MLH, Junction, HackZurich, bank hackathons): which approaches recur, which won prizes?

### Takeaway
Hackathon entries on this theme fall into about six recurring templates: (a) behavioral CAPTCHAs that read mouse or typing dynamics, (b) "fun" CAPTCHAs such as mini-games, gestures, tracing or emotion/face mimicry, (c) deepfake or AI-content detectors, (d) Turing-test chat or party games, (e) "proof of human authorship" for writing via keystroke telemetry, and (f) World ID / proof-of-personhood gating on Web3. Deepfake detectors and World ID gating are the most saturated. Deepfake detectors win prizes often at general and student hackathons. No public hackathon gallery was found that matches the "ESTI UMAN?" Deutsche Bank event.

### Cited Findings
**Behavioral / biometric CAPTCHA replacements (very common)**
- **MousePass** (Devpost): passwordless login that tracks mouse movement while the user answers personal questions, looking for intruder "hesitation and confusion"; built with TensorFlow. — [Devpost](https://devpost.com/software/mouse-pass-j5b0f9) (snippet only)
- **PlayProof** (Devpost): game-style verification. It reports that mouse-movement features such as jerk and path efficiency predict humanness better than click accuracy. — [Devpost](https://devpost.com/software/playproof) (snippet only; UNVERIFIED)
- **Continuous Authentication using Behavioral Biometrics** (Devpost). — [Devpost](https://devpost.com/software/continuous-authentication-using-behavioral-biometrics-jc3810) (snippet only)
- **Motion Captcha** (Devpost): the user performs on-screen gesture commands, detected with a Leap Motion sensor. — [Devpost](https://devpost.com/software/motion-captcha-m4ppr)
- **Creative Captcha** (trace an outline) and **Cortex** (audio-description tasks). — [Creative Captcha](https://devpost.com/software/creative-captcha); [Cortex](https://devpost.com/software/cortex-fip5s3)
- **"IM NOT A ROBOT - CAPTCHA v.4"** (Devpost): generates nonsensical AI images so that image-to-text models have no obvious description to match. — [Devpost](https://devpost.com/software/im-not-a-robot-captcha-v-4) (snippet only)
- A Devpost project claims that "almost every LLM agent gets 60-90% of human verification correct" (self-reported, UNVERIFIED). — [Devpost search snippet via Mindprint/related pages](https://devpost.com/software/mindprint)
- **Emotcha**: Devpost search results list it as "a captcha alternative, based on our most human qualities, emotion". The project page could not be opened, so its event and prize are unknown (UNVERIFIED). — [Devpost search listing](https://devpost.com/software/search?query=is%3Afeatured%3Awinner+is%3Awinner&per_page=500)
- **emoCAPTCHA** (GitHub, not confirmed as a hackathon entry): shows an emoji and the user must mimic the facial expression on camera; scoring runs on-device with MediaPipe. Academic precedent: EmojiTCHA (IFIP 2017) and the 2012 "Civil Rights CAPTCHA", which asked how you feel about a news event. — [GitHub](https://github.zerozr99.workers.dev/kazuki-sf/emoCAPTCHA); [EmojiTCHA](https://dl.ifip.org/hal-01649012v1); [Gizmodo 2012](https://gizmodo.com/prove-youre-a-human-by-telling-this-captcha-you-have-th-5949686)

**Mini-game CAPTCHAs (common, and attacked as gimmicks)**
- **"Prove you're human by winning a claw machine"** (playcaptcha npm package; demo at feralui.vercel.app): Show HN, 79 points and 53 comments. The author says it "checks that someone is playing, not who they are". Commenters said: the callback can be called directly to bypass it; a Claude model "one-shotted" it; the target is always the front-most object; it hurts accessibility; games get tedious. Suggested alternatives were proof-of-work (Anubis-style), chess puzzles, and a "reverse captcha" that only machines can solve. — [Hacker News](https://news.ycombinator.com/item?id=48503806)
- **DEV Community challenge "CAPTCHA for Humans"**: five tasks, pass 4 of 5 to be "Human Confirmed"; the author failed their own test. — [DEV](https://dev.to/solido/day-6-i-built-a-captcha-to-prove-youre-human-and-failed-my-own-1clh)
- **"Verifying Humans by Replaying Their Input"**: the answer is *how* you moved (timing, speed curve, micro-corrections). — [DEV](https://dev.to/msrabubakr/verifying-humans-by-replaying-their-input-a-different-take-on-captcha-1bea)

**Reverse CAPTCHA / satire (fairly common as a joke format)**
- **onlybots** (Devpost): humans must prove they are robots by moving the cursor robotically; inspired by reCAPTCHA. — [Devpost](https://devpost.com/software/onlybots-8u2e03)
- **"I Am Not a Robot"** (Devpost): parody game that reportedly uses Claude to judge how "human" the user's answers are (UNVERIFIED, snippet only). — [Devpost](https://devpost.com/software/iamnotarobot)
- **Humanproof.dev**: "Prove you're not human". — [humanproof.dev](https://humanproof.dev/)
- **"Proof of Human: I built a reverse Turing test after getting flagged as AI"** (DEV). — [DEV](https://dev.to/dannwaneri/proof-of-human-i-built-a-reverse-turing-test-after-getting-flagged-as-ai-31e7)

**Proof of human authorship via keystroke and writing telemetry (growing since 2024)**
- **HumanSign** (Devpost): browser extension that passively records typing flight time and dwell time, without storing content, and issues a cryptographic certificate of human authorship. — [Devpost](https://devpost.com/software/humansign)
- **Mindprint** (Devpost): records writing-process signals such as pauses and edits. — [Devpost](https://devpost.com/software/mindprint)

**Deepfake / AI-content detectors (most saturated category)**
- **Proofy.AI** claims first place at a national hackathon at IIT Delhi (₹50,000) and an honorable mention at the Gemini 3 Hackathon; includes a mobile app, web platform and browser extension (self-reported). — [Devpost](https://devpost.com/software/fakey-ai)
- **DeFake**: 1st place at PennApps XX; SVM classifier for deepfake video (older, about 2019). — [Devpost](https://devpost.com/software/don-t-be-fake)
- **OxHack 2026**: a project titled "Deepfake Detector" listed as Winner, Runner Up. — [OxHack 2026 gallery](https://oxhack-2026.devpost.com/project-gallery)
- **SS Hacker Team Cybersecurity GLOBAL Challenge 2026**: KAVACH (deepfake audio detection) placed 2nd. — [Devpost gallery](https://sshackerteamglobal.devpost.com/project-gallery)
- **EPFL DeepFake Mini-Hackathon** (Sep 2024): separate generate and detect tracks, $3,500 pool. — [Devpost](https://deepfake-epfl-hackathon.devpost.com/)
- **GPT4o: Code & Conquer**: a deepfake detection project received an honorable mention. — [Devpost](https://gpt4o-code-conquer.devpost.com/updates/33073-announcing-the-winners-of-the-gpt4o-code-conquer-hackathon)
- **Junction X Budapest**: a GitHub repo is tagged "challenge-winner, deepfake-detection, grand-winner" (year unknown; UNVERIFIED). — [ecosyste.ms](https://awesome.ecosyste.ms/projects/github.com%2Fdanielbacsur%2Fjunction-x-budapest-hackathon)

**Turing-test / human-or-AI games at hackathons (common)**
- **The Turing Test: The Game Show** (Devpost): real-time browser party game where humans and AIs compete; cites humanornot.ai as inspiration. — [Devpost](https://devpost.com/software/the-turing-test-the-game-show)
- **The Turing Test** (Devpost): one observer against a team of 3 humans plus 1 AI (OpenAI API). — [Devpost](https://devpost.com/software/the-turing-test)
- **GENPTCHA** (Devpost): "cyberpunk-themed Adversarial Turing Test Game"; one mode has players judge a human-written text against Gemini 3 output. — [Devpost](https://devpost.com/software/genptcha)
- **Turing Machines / Turing Blend** (Devpost): adds ElevenLabs voice. — [Devpost](https://devpost.com/software/turing-machines)
- **Bot or Not: Turing Test** (Devfolio) and **Bot or Not 2** (Google AI / Gemini competition). — [Devfolio](https://devfolio.co/projects/bot-or-not-turing-test-6bd8); [ai.google.dev](https://ai.google.dev/competition/projects/bot-or-not-2)
- **Tureeng** (Gemini API competition). — [ai.google.dev](https://ai.google.dev/competition/projects/tureeng)
- **Bots Against Humanity** (Devpost): Cards Against Humanity against AI players; can you tell them apart? — [Devpost](https://devpost.com/software/bots-against-humanity)
- DEV Community challenge entries: "The Turing Interrogation", "Turing's Mirror", "Imitation: the Turing test from the inside", "BotSpot", "Among Liars: the 7th player isn't human", and "The Imitation Game: a reverse Turing test set on June 21, 1952". — [DEV 1](https://dev.to/gautam_prajapati/-the-turing-interrogation-f1e); [DEV 2](https://dev.to/tejas164321/turings-mirror-a-game-about-the-question-we-still-havent-answered-1e3o); [DEV 3](https://dev.to/himanshu_748/imitation-the-turing-test-from-the-inside-3lce); [DEV 4](https://dev.to/harishkotra/engineering-the-modern-turing-test-building-botspot-o6e); [DEV 5](https://dev.to/mirshah12/among-liars-the-7th-player-isnt-human-345h); [DEV 6](https://dev.to/dj29/the-imitation-game-a-reverse-turing-test-set-on-june-21-1952-4dl2)

**Sponsor challenges on the theme**
- **HackRice 16**: Persona sponsored a "Prove You're Human" challenge (1 winner) asking for something where access depends on a verified human. — [HackRice 16 Devpost](https://hackrice-16.devpost.com/?ref_feature=challenge&ref_medium=discover)

**Bank hackathons**
- Deutsche Bank's internal Global Hackathon reached its 10th edition in 2026: 4,000+ employees in 21 locations, AI-themed, and 15,000+ participants over the decade. No public project list on human verification was found. — [db.com](https://www.db.com/news/detail/20260723-deutsche-bank-s-global-hackathon-marks-10-years-of-turning-ideas-into-action)
- Deutsche Bank (with HSBC and TikTok) was reported as using digital ID solutions from Privado ID / Billions Network, so the sponsor already has a link to proof-of-personhood vendors. — [cryptonews](https://cryptonews.com/news/deutsche-bank-hsbc-tiktok-tap-digital-id-solutions-from-privados-privacy-first-billions-network/); [Benzinga](https://benzinga.com/content/44048473/deutsche-bank-hsbc-tiktok-tap-digital-id-solutions-from-privados-privacy-first-billions-network)

### Inferences
- Rough saturation ranking from the volume of search hits (qualitative, not a count): deepfake/AI-content detector > World ID or proof-of-personhood gating (Web3 events) > Turing-test chat game > behavioral mouse/keystroke CAPTCHA > fun or mini-game CAPTCHA > emotion/face-mimic CAPTCHA > keystroke authorship certificate > reverse CAPTCHA satire.
- Judges at a 2026 event have probably seen "chat with someone, guess human or AI" and "upload media, get a deepfake score" many times. Using either as the core idea is a risk for the originality criterion.
- A recurring weakness is that mini-game and behavioral CAPTCHAs are easily solved by current agents (see the HN claw-machine thread). A project that can show it resists LLM and computer-use agents would stand out.
- A bank sponsor is likely to value banking-relevant framings: fraud, account takeover, voice-clone calls to call centers, and agent-initiated payments.

### Gaps
- Devpost and ETHGlobal pages could not be fetched (403), so prize claims and dates are snippet-level only, and Emotcha's event and award are unknown.
- No results found for MLH-, HackZurich-, ING- or BBVA-specific projects on this theme. No public gallery for "ESTI UMAN?" was found ("Ești uman?" is Romanian for "Are you human?", which suggests the Bucharest DB tech center, but this is UNVERIFIED).
- No reliable count of how many Devpost projects exist per category.

## 2. ETHGlobal / Worldcoin hackathons: World ID integrations, how many and what kinds

### Takeaway
World (Worldcoin) has sponsored World ID tracks at most ETHGlobal events since 2023, with pool prizes paid to every integrating team, so World ID integrations number in the hundreds. Almost all of them use World ID as a one-human-one-account gate for voting, reviews, raffles, airdrops, dating or rewards. The 2026 shift is toward AgentKit: binding a verified human to an AI agent.

### Cited Findings
- ETHGlobal Tokyo (2023): "nearly one in six" projects used the World ID SDK. — [World blog](https://world.org/blog/world/hackathon-recap-worldcoin-orb-visits-japan)
- ETHGlobal London 2024 World prizes: Best World ID Usage ($10k), Best Governance App, Best Public Goods use case, plus a pool prize for any team that integrated World ID in good faith (Sign in with World ID or Incognito Actions, with proof validated on a backend or contract). Past winners include "dating apps, coupon programs, agricultural finance". — [ETHGlobal London prizes](https://web.ethglobal.com/events/london2024/prizes/worldcoin); [ETHGlobal London](https://ethglobal.com/events/london2024/prizes)
- ETHGlobal Singapore 2024: $10k "Best Use of World ID"; $2,500 pool split among all integrating teams, with a cap of 49 teams mentioned. — [ETHGlobal Singapore prizes](https://ethglobal.com/events/singapore2024/prizes)
- ETHGlobal New York 2026: World ID track judged on a "novel" use case and integration readiness. — [ETHGlobal NY 2026 prizes](https://ethglobal.com/events/newyork2026/prizes)
- Example projects (all snippet-level):
  - **Proof-of-Human** (ETHGlobal NY 2026): bot-proof drops where "1 verified human = 1 raffle slot, for both web users and AI agents"; 1st place in the World AgentKit track. — [ETHGlobal](https://ethglobal.com/showcase/proof-of-human-1cg2d)
  - **Verified Human** (ETHGlobal Cannes): World ID plus secp256k1 signatures to mark BTC/EVM addresses as human; World pool prize. — [ETHGlobal](https://ethglobal.com/showcase/verified-human-bcero)
  - **HumanENS** (Cannes 2026): World ID linked to ENS names. — [ETHGlobal showcase](https://ethglobal.com/showcase/?page=29)
  - **Proof of Voice**: human-verified online voting via IDKit. — [ETHGlobal](https://ethglobal.com/showcase/proof-of-voice-s1kcq)
  - **REVIEWs / StreamAid** (Prague): reviews only from verified humans. **OWL** (Superhack 2024): anonymous complaints. **Swagly**: 2x reward multiplier for verified humans. **identifi**; **Worldcoin-ENS**. — [ETHGlobal showcase search](https://ethglobal.com/showcase?page=90); [Swagly](https://ethglobal.com/showcase/swagly-n99om); [identifi](https://ethglobal.com/showcase/identifi-hbpyp); [worldcoin-ens](https://web.ethglobal.com/showcase/worldcoin-ens-3t0c9)
  - ETHGlobal Buenos Aires 2025 World-track projects include Halo, marriageDAO and png.fun. — [ETHGlobal Explorer](https://www.ethglobalexplorer.com/)
- Older proof-of-humanity hackathon projects also build on the Kleros Proof of Humanity registry and Sismo badges. — [Devpost snippets](https://devpost.com/software/hyro)

### Inferences
- "Gate X behind World ID" (votes, reviews, airdrops, raffles, dating) is the single most cloned pattern in this space. Avoid it unless the twist is new.
- The novel direction in 2026 is human-behind-agent delegation (AgentKit). Even there, the first winners are still applying it to raffles and drops.

### Gaps
- No aggregate count of World ID integrations across ETHGlobal events was found. "Hundreds" is an inference from pool-prize structure and the Tokyo one-in-six figure.

## 3. Startups and products 2024-2026: one line each (signal, funding)

### Takeaway
The commercial field has split into four camps: (1) biometric proof-of-personhood networks (iris, palm, face plus ZK); (2) invisible behavioral or proof-of-work CAPTCHA replacements; (3) deepfake and voice-clone detection for enterprise and banking; (4) since 2025, "Know Your Agent" (KYA): binding AI agents to verified humans and to payments. The fourth camp is the fastest-growing and is directly relevant to a bank sponsor.

### Cited Findings
**Proof-of-personhood networks**
- **World / Tools for Humanity**: iris scan by the Orb; Orb Mini (phone-sized) unveiled 30 Apr 2025; plan for 7,500 Orbs in the US; around 26M accounts and 12M verified at launch, 12.5M+ verified by May 2025; partners named in coverage include Visa and Match Group. Funding: $135M token sale in May 2025. Totals reported as $194M over 3 rounds or about $250M over 4 rounds; sources conflict. — [TechCrunch](https://techcrunch.com/2025/04/30/sam-altmans-world-unveils-a-mobile-verification-device/?rand=23331); [Biometric Update](https://www.biometricupdate.com/202505/world-raises-135m-to-support-expansion); [AOL](https://www.aol.com/worldcoins-orb-mini-launches-u-184904573.html); [TechCrunch 2024 rebrand](https://techcrunch.com/2024/10/17/sam-altmans-worldcoin-becomes-world-and-shows-new-iris-scanning-orb-to-prove-your-humanity)
- **World AgentKit** (beta 17 Mar 2026): links a person's World ID to multiple AI agents to fight Sybil attacks; NFC passport/ID support planned. Cloudflare and Tools for Humanity proposed an agent identity framework in Nov 2026. — [aiforautomation](https://aiforautomation.io/news/2026-03-18-world-agentkit-coinbase-ai-agent-identity-verification); [Biometric Update](https://www.biometricupdate.com/202611/cloudflare-tools-for-humanity-propose-identity-framework-for-ai-agent-access)
- **Humanity Protocol**: palm scan plus ZK; $30M seed at $1B (May 2024, Kingsway); $20M at $1.1B FDV (Jan 2025, Pantera and Jump). — [The Block](https://www.theblock.co/post/294631/web3-digital-identity-startup-humanity-protocol-raises-30-million-at-a-1-billion-valuation); [The Block](https://www.theblock.co/post/337538/pantera-capital-and-jump-crypto-lead-20-million-funding-round-for-humanity-protocol)
- **Billions Network** (formerly Privado ID, formerly Polygon ID): phone and passport-based ZK identity for "humans and AI"; about $30M raised (Coinbase Ventures, Polychain and others); CB Insights says $35M. Reported users include Deutsche Bank, HSBC and TikTok. — [Biometric Update](https://www.biometricupdate.com/202508/billions-reveals-30m-backing-signs-sentient-partnership); [CB Insights](https://www.cbinsights.com/company/polygon-id/financials); [cryptonews](https://cryptonews.com/news/deutsche-bank-hsbc-tiktok-tap-digital-id-solutions-from-privados-privacy-first-billions-network/)
- **Human Passport** (formerly Gitcoin Passport): stamp aggregator of credentials producing a Sybil score; acquired by Holonym / human.tech for about $10M (announced Feb 2025); 2M+ users and 35M+ credentials; moving to ZK. — [Decrypt](https://decrypt.co/305249/holonym-foundation-acquires-gitcoin-passport-to-onboard-its-2m-users-to-create-worlds-largest-proof-of-humanity-solution); [Cointelegraph](https://cointelegraph.com/news/zk-identity-holonym-acquire-gitcoin-passport-10-million)
- **VeryAI**: "proof of reality"; $10M seed led by Polychain (UNVERIFIED, single snippet). — [Bitcoin.com](https://news.bitcoin.com/polychain-capital-leads-10m-seed-for-veryais-human-centric-internet-vision)

**Invisible / behavioral CAPTCHA replacements**
- **Roundtable Proof of Human**: invisible behavioral-biometrics API (typing, mouse, scroll) with a real-time humanness score; launched Aug 2025; YC-listed; funding not found. — [YC](https://www.ycombinator.com/companies/roundtable); [Biometric Update](https://www.biometricupdate.com/202508/roundtable-launches-system-to-detect-bots-using-behavioral-biometrics); [Roundtable research](https://research.roundtable.ai/proof-of-human)
- **Prosopo Procaptcha**: privacy and GDPR-focused CAPTCHA, now pitching "agent trust management"; funding not found. — [prosopo.io](https://prosopo.io/products/bot-defense/)
- **Friendly Captcha**: background proof-of-work puzzle, no images, no tracking cookies; funding not found. — [Friendly Captcha](https://friendlycaptcha.com/insights/bot-protection/)
- **Castle**: bot score from interaction analysis, headless-browser detection and email-domain age, for account-abuse prevention. — [Castle docs](https://docs.castle.io/docs/bot-detection)
- **HumanProof**: "proof you're human, no puzzles" from movement, scroll and typing shape. — [humanproof.work](https://humanproof.work/)
- **Cloudflare Web Bot Auth / signed agents**: agents cryptographically sign HTTP requests, inverting the problem from "prove human" to "prove which bot". — [Cloudflare blog](https://blog.cloudflare.com/signed-agents/)

**Identity verification (KYC) moving into agents**
- **Persona**: document, selfie and liveness KYC; $200M Series D at $2B (30 Apr 2025), with an explicit plan to verify "both humans and AI agents". — [Persona blog](https://withpersona.com/blog/series-d); [Finextra](https://finextra.com/newsarticle/45912/persona-raises-200m-to-build-verified-identity-layer-for-an-agentic-ai-world)
- **Incode**: pitched as a "trust layer for AI agents" that ties every agent to a live verified human and that person's mandate; funding not found in this session. — [snippet in Skyfire/KYA search results; UNVERIFIED]
- **Sardine**: device, behavior and fraud risk platform; $70M Series C (Feb 2025, Activant), $145M total. — [Business Wire](https://www.businesswire.com/news/home/20250211169372/en/Sardine-AI-Raises-%252470M-to-Make-Fraud-and-Compliance-Teams-More-Productive)

**Deepfake / voice-clone detection**
- **GetReal (Security/Labs)**, co-founded by Hany Farid: forensic deepfake detection; $17.5M Series A (Mar 2025; Forgepoint named as lead in one source). — [TechCrunch](https://techcrunch.com/2025/03/26/has-getreal-cracked-the-code-on-ai-deepfakes-18m-and-an-impressive-client-list-says-yes); [SecurityWeek](https://www.securityweek.com/getreal-security-raises-17-5-million-to-tackle-gen-ai-threats/amp/)
- **Reality Defender**: multimodal deepfake detection; $15M Series A (DCVC), and a SecurityWeek headline "banks $33M"; dates not verified. — [SecurityWeek](https://www.securityweek.com/reality-defender-banks-33m-to-tackle-ai-generated-deepfakes/); [Reality Defender](https://www.realitydefender.com/blog/expanding-reality-defender)
- **Pindrop**: call-center voice liveness and deepfake detection; a "$100M to expand deepfake detection" headline was seen, details not verified (UNVERIFIED). — [SecurityWeek link via search](https://www.securityweek.com/reality-defender-banks-33m-to-tackle-ai-generated-deepfakes/)
- **Clarity**: no funding information found.

**Know Your Agent (KYA) / agent identity and payments**
- **Vouched**: KYA suite (agent onboarding, credential checks, monitoring); $17M Series A (4 Sep 2025, Spring Rock). — [Vouched](https://www.vouched.id/learn/vouched-announces-17-million-series-a-to-accelerate-expansion-building-on-know-your-agent-kya-suite-success); [Mobile ID World](https://mobileidworld.com/vouched-raises-17m-series-a-to-expand-ai-agent-identity-verification-platform/)
- **Baselayer**: KYA credentials showing who deployed an agent, whom it represents and what it may do; $35M Series A led by M13 (Sep 2026). — [TechTimes](https://www.techtimes.com/articles/327943/20260923/baselayer-raises-35m-build-ai-agent-identity-verification-no-law-yet-requires.htm); [Forkast](https://forkast.news/baselayer-raises-35m-to-build-the-know-your-agent-layer-agentic-commerce-needs/)
- **Skyfire**: KYAPay, a signed JWT carrying agent identity and payment authority (IETF draft, open-source reference implementation); Dec 2025 demo with Visa Intelligent Commerce. Seed reported as $8.5M (UNVERIFIED); Skyfire, Basis Theory and Nekuda reportedly raised about $50M combined. — [IETF draft](https://www.ietf.org/archive/id/draft-skyfire-kyapayprofile-01.html); [Skyfire](https://skyfire.xyz/skyfire-launches-identity-and-payments-for-autonomous-ai-agents/); [Rye](https://rye.com/blog/agentic-commerce-startups)
- **Payman**: AI-to-human payments API; funding not found. **Prove**: registry-backed credentials for agent authorization (UNVERIFIED snippet); no "Verified Agent" announcement found.
- There is no mandatory US standard requiring agents to be verified before transacting. — [TechTimes](https://www.techtimes.com/articles/327943/20260923/baselayer-raises-35m-build-ai-agent-identity-verification-no-law-yet-requires.htm)

### Inferences
- Signals already "owned" by funded companies: iris (World), palm (Humanity Protocol), face and document liveness (Persona, Incode), passive behavior (Roundtable, Castle, Sardine), proof-of-work (Friendly Captcha), media forensics (GetReal, Reality Defender), voice (Pindrop). A student prototype will not beat any of these on the same signal. The originality has to come from the interaction design or a new question.
- The flyer's "iris analysis" hint maps directly to World's Orb, so judges will likely compare any iris idea with World. "Empathetic response?" has no commercial player.

### Gaps
- Funding for Roundtable, Prosopo, Friendly Captcha, Castle, Clarity, Payman, Incode and Prove was not confirmed in this session. Pindrop and Reality Defender round dates are unverified.

## 4. Games and public experiments on human vs AI

### Takeaway
Two-minute "chat and guess" games are the archetype, and they have been played millions of times since 2023. LLMs now pass that format: GPT-4.5 with a persona was judged human more often than real humans. The fresh 2026 viral hit was a role reversal (humans pretending to be AI), which shows that inversion still gets attention.

### Cited Findings
- **Human or Not** (AI21 Labs, launched Apr 2023): two-minute anonymous chat, then guess. Over 1.5M participants and over 10M conversations (figures vary by source). 32% could not tell human from AI; 73% correct when the partner was human, 60% when it was a bot. Paper: arXiv 2305.20010. — [AI21 press release](https://prnewswire.com/news-releases/ai21-labs-human-or-not-the-largest-turing-test-to-date-finds-that-32-of-people-cant-tell-the-difference-between-a-human-and-ai-301838505.html); [arXiv](https://arxiv.org/abs/2305.20010)
- Successors: humanornot.so (fan successor) and "Human or Not 2", both still played in 2026 (aggregator sources). — [humanornot.so](https://humanornot.so/blog/what-happened-to-humanornot-original-website); [Product Hunt](https://www.producthunt.com/posts/humanornot-so); [AutoGPT list](https://autogpt.net/top-10-ai-games/)
- **Jones & Bergen (UCSD), "Large Language Models Pass the Turing Test"** (arXiv 2503.23674, 31 Mar 2025, preprint): a three-party test in which GPT-4.5 with a humanlike persona was judged human 73% of the time, more than the real humans. LLaMa-3.1-405B scored 56%, ELIZA 23% and GPT-4o 21%. Without the persona the score dropped; sources disagree on the exact figure (36% or 49%). The test ran on Jones's turingtest.live platform. — [arXiv](https://arxiv.org/abs/2503.23674v1); [Live Science](https://www.livescience.com/technology/artificial-intelligence/open-ai-gpt-4-5-is-the-first-ai-model-to-pass-an-authentic-turing-test-scientists-say)
- A viral "Chatroulette-style browser game" that challenges you to tell whether your partner is human or AI (PC Gamer). The name could not be extracted. — [PC Gamer](https://www.pcgamer.com/games/this-viral-chatroulette-style-browser-game-challenges-you-to-figure-out-if-your-partner-is-human-or-ai-and-i-keep-failing/)
- **Your AI Slop Bores Me** (Mihir Maroju, launched 2 Mar 2026): a parody in which humans answer prompts pretending to be AI chatbots (text or sketches, 75-second limit, credit economy, "thinking mode" for 150 seconds). About 50M hits and about 16k concurrent users by March 2026; positive press. — [Wikipedia](https://en.wikipedia.org/wiki/Your_AI_Slop_Bores_Me)
- **Gandalf** (Lakera): gamified prompt-injection levels; 1M+ players, 40M+ prompts by July 2024 (80M+ claimed later); produced research datasets and the "Gandalf the Red" paper. A model for turning adversarial human vs AI interaction into a game that also collects data. — [Lakera](https://lakera.ai/news/gandalf-new-ui-and-enhanced-ai-security-education); [The Register](https://www.theregister.com/2023/09/17/gandalf_prompt_injection_game/); [arXiv](https://arxiv.org/html/2501.07927v3)
- **University of Zurich covert experiment on r/changemyview** (Nov 2024 to Mar 2025): AI accounts posing as real personas posted 1,000+ comments; reported as 3 to 6 times more persuasive than humans; Reddit called it "deeply wrong"; the researchers decided not to publish. — [404 Media](https://404media.co/researchers-secretly-ran-a-massive-unauthorized-ai-persuasion-experiment-on-reddit-users); [PC Gamer](https://www.pcgamer.com/software/ai/outraged-redditors-discover-they-have-been-subject-to-a-secret-chatbot-experiment-that-found-ai-posts-were-three-to-six-times-more-persuasive-than-humans); [The Register](https://www.theregister.com/2025/04/29/swiss_boffins_admit_to_secretly)
- Pre-2023 references, from background knowledge and not re-verified in this session (UNVERIFIED): Which Face Is Real (UW, Bergstrom and West, 2019); MIT Media Lab Detect Fakes (2020); "Humanity's Last Exam" (CAIS and Scale AI, Jan 2025), a hard benchmark rather than a game.

### Inferences
- Plain text "chat and guess" is now both a cliché and scientifically "solved" in AI's favor. Judges may know the 73% result. A text Turing game needs a twist: new modality, stakes, multiplayer, or inversion.
- Inversion (humans imitating AI, or AI trying to prove it is human) and adversarial gamification (Gandalf) are the formats that went viral recently.

### Gaps
- The name and stats of the PC Gamer viral chat game were not retrieved. No 2025-2026 data was found on image or voice "spot the AI" game accuracy.

## 5. Creative and art projects on the human/AI boundary

### Takeaway
Art practice has explored Turing games with cooperating humans, EEG-based "Voight-Kampff" empathy machines, and Blade Runner-style empathy questionnaires. Empathy as a test is a known artistic trope (Philip K. Dick's Voight-Kampff test), but there are almost no functional apps built on it.

### Cited Findings
- **The Turing Game** (Nessler, Aichinger, Leitner; SCCH / JKU / LIT Law Lab): two humans cooperate in a text chat to identify the AI among three players; the AI wins if it convinces at least one human. Shown at Ars Electronica (the page is under the 2024 "HOPE" festival; one search snippet tied it to 2025, so the date conflicts). Playable at turinggame.ai. — [Ars Electronica](https://ars.electronica.art/hope/?p=11852)
- Ars Electronica 2025 related works: **HUMAN OVERS[A]IGHT: THE OPS ROOM** (interactive installation on human oversight of high-risk AI, JKU) and **Requiem for an Exit** (Golden Nica 2025; 4m robot with an AI-generated plus human-performed voice and face). — [JKU](https://www.jku.at/en/ars-electronica-2025-panic-yes-no/human-oversaight-the-ops-room/); [Ars Electronica](https://ars.electronica.art/panic/en/view/requiem-for-an-exit-21e38ddb450c8183aeddc7f9f5eaf404)
- **Voight-Kampff 2.0** (ACM 2022): an EEG art piece where the emotional fluctuations caused by empathy decide human vs machine. Related work: the **"Humanity Test"** EEG multi-person interactive system (2024 paper). — [ACM DL](https://dl.acm.org/doi/10.1145/3550470.3558423); [PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11679976/)
- **Reverse Voight-Kampff Test** (Jeanyoon Choi, 2023). — [jeanyoon.ch](https://jeanyoon.ch/oi/experiments/reverse-voight-kampff-test)
- Fan web apps: **voightkampff.app** (spoken answers via camera and mic), **blade-runner-test** (web questionnaire producing an "empathy index"), and a terminal Python version. — [voightkampff.app](https://voightkampff.app/); [GitHub](https://github.com/aznikline/blade-runner-test); [GitHub](https://github.com/polerix/voigt-kampff-empathy-test)

### Inferences
- An "empathetic response" test (the flyer hint) has precedent in sci-fi and art but appears underbuilt as a working, scored product. Judges will recognize the Blade Runner reference, so the team should lean into the 2080 sci-fi framing on purpose rather than pretend it is new.
- A known weakness: LLMs produce fluent empathetic text. A credible empathy test would need signals that are hard to fake in real time, such as timing, voice prosody, facial micro-expressions, or consistency across modalities, or it would need to reframe the test (for example, measuring the evaluator rather than the subject).

### Gaps
- No Ars Electronica work specifically about "proof of personhood" was found.
- No hackathon project explicitly built around an empathy-based human test was found.

## 6. Gaps and underexplored angles (synthesis)

### Takeaway
The crowded zones are binary "human/not human" gates, deepfake upload-and-score detectors, plain text Turing chat games, and World ID gating. Underexplored angles that fit a 24-hour, three-person web/mobile build: human-behind-the-agent verification, graded "humanness" scores, multiplayer live human-vs-AI challenge-response, physical-world and multi-modal challenges, and inversion formats.

### Cited Findings
- Agent-human binding is new and commercially hot (World AgentKit, Mar 2026; Vouched KYA, Sep 2025; Baselayer, Sep 2026; Skyfire KYAPay; Cloudflare signed agents), but only about one hackathon example (Proof-of-Human, ETHGlobal NY 2026) was found, and it applies the idea to raffles. — [aiforautomation](https://aiforautomation.io/news/2026-03-18-world-agentkit-coinbase-ai-agent-identity-verification); [Vouched](https://www.vouched.id/learn/vouched-announces-17-million-series-a-to-accelerate-expansion-building-on-know-your-agent-kya-suite-success); [ETHGlobal](https://ethglobal.com/showcase/proof-of-human-1cg2d)
- Game CAPTCHAs are criticized as accessible to bots and inaccessible to disabled humans. — [HN](https://news.ycombinator.com/item?id=48503806)
- Graded humanness exists only as invisible back-end scores (Roundtable, Castle). No consumer-facing "how human are you" meter was found in hackathon search results. — [Roundtable](https://research.roundtable.ai/proof-of-human); [Devpost search for humanity score: no match](https://devpost.com/software/bots-against-humanity)
- Cooperative and multiplayer human-vs-AI formats exist mainly as art installations (The Turing Game) and party games, not as verification. — [Ars Electronica](https://ars.electronica.art/hope/?p=11852)
- Human-as-AI inversion went viral in 2026 (Your AI Slop Bores Me). — [Wikipedia](https://en.wikipedia.org/wiki/Your_AI_Slop_Bores_Me)

### Inferences (candidate gaps, ranked by how underexplored they appeared)
1. **Verify the human behind an AI agent, in a banking context.** For example, an agent requests a payment and the bank pings the human with a fast, context-bound challenge the agent cannot answer, such as something only present in the physical world or the human's live reaction. Strongly relevant to a bank sponsor; almost no hackathon examples found.
2. **Humanness as a spectrum or profile rather than a binary.** A "human-ness score" across several channels (timing irregularity, emotional appropriateness, embodied action, creativity) with an explainable radar chart. Commercial scores are hidden; nobody shows them to users.
3. **Empathy / affective challenge-response with anti-LLM design.** Measure *latency and physiological or facial congruence* of an empathetic reaction (webcam micro-expressions, voice prosody), not the text of the answer. Ties to the flyer hint. Art precedent exists; product precedent was not found.
4. **Physical-world challenge-response.** "Show me something that wasn't true 5 seconds ago": a random physical action, object or lighting change verified by camera, or iris/pupil reflex to a screen flash (pupillary light reflex as liveness). This ties to the "iris analysis" hint without copying the World Orb, and works in a browser with MediaPipe. It is a hypothesis, and a 24-hour feasibility check is needed.
5. **Live multiplayer human-vs-AI challenge arena.** Humans and AI agents attempt the same "prove you're human" challenges live; the crowd votes; the system learns which challenges still separate humans from AI. A Gandalf-style data flywheel. Few verification-oriented examples were found.
6. **Inversion / reverse tests.** AI must prove it is human to a human jury, or humans must convince an AI judge, framed in the year 2080. Viral precedent exists (YASBM, onlybots), so it is moderately explored but still fresh in verification framing.
7. **Mutual / continuous verification in conversation.** Both parties in a call or chat continuously verify each other (anti-voice-clone for bank calls). Pindrop covers enterprise call centers, but a consumer-side "safe word / shared memory challenge" app was not found in hackathon results (UNVERIFIED absence).
8. **Privacy-preserving / accessible human proof.** Hackathon CAPTCHA projects rarely address accessibility, which is the main criticism of game CAPTCHAs.

### Gaps
- Absence claims ("not found") are based on search snippets, because the galleries could not be browsed fully. A manual Devpost search by the team for "empathy captcha", "pupil reflex", and "agent human verification" before committing to an idea is recommended.
