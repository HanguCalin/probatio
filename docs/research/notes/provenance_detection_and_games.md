# AI-Content Provenance & Detection (Text, Image, Audio, Video) + Human-vs-AI Games — Fact Base for a 24h Hackathon

Research date: 2026-12-05. Scope: what works, what fails, and what a 3-person team can build with in 24 hours (web/mobile, Python/JS). Vendor-reported numbers are flagged as such. "UNVERIFIED" = only one source, or only secondary/low-quality sources.

---

## 1. C2PA / Content Credentials: spec status, adoption, stripping, tooling, "proof of human capture"

### Takeaway
C2PA (spec v2.2, May 2025) is the leading provenance standard, and capture-time signing on phones is now real: Pixel 10 signs every Pixel Camera photo with hardware-backed keys. But metadata is routinely stripped. A Washington Post test (Oct 2025) found no major social platform kept credentials on an uploaded Sora video. So C2PA can prove "this was signed by a real camera", but a missing credential proves nothing. For a hackathon, the open-source c2pa-python and c2pa-js SDKs plus c2patool are usable within hours.

### Cited Findings
**Spec status**
- C2PA Technical Specification v2.2 was published in May 2025, announced by Adobe's Leonard Rosenthol on the W3C credibility list along with a revamped Explainer — [W3C list](https://lists.w3.org/Archives/Public/public-credibility/2025May/0001.html); spec at [c2pa.org 2.2](https://spec.c2pa.org/specifications/specifications/2.2/specs/C2PA_Specification)
- YouTube's "Captured with a camera" label requires a camera, app or software that supports C2PA v2.1 or higher. The label appears only if the C2PA metadata shows the video was recorded on a device and not edited. A missing label does not mean the content was altered — [YouTube Help](https://support.google.com/youtube/answer/15446725); [PetaPixel, Oct 2024](https://petapixel.com/2024/10/16/youtubes-new-content-credentials-point-toward-a-more-transparent-future-for-video-content)

**Adoption on phones and cameras: "proof of human capture"**
- **Google Pixel 10 (announced Aug 2025; Google security blog, Sep 10 2025):**
  - Pixel Camera attaches Content Credentials to every JPEG it captures. Google calls it "the first [lineup] to have Content Credentials built in across every photo created by Pixel Camera."
  - It achieved **Assurance Level 2**, the highest level the C2PA Conformance Program defines, which Google says is currently possible only on Android.
  - Signing keys are generated and stored in Android StrongBox on the Titan M2 chip. Google's CAs check Key Attestation (genuine device, Play Protect certified, recent patches, genuine app) before issuing certificates.
  - Each key and certificate signs exactly one image, so photos can't be linked to each other.
  - An on-device offline timestamp authority means signing works without connectivity.
  - Google Photos adds credentials to AI-edited images and shows them in an "About" panel.
  - Google explicitly argues against an "AI vs not-AI" split. It proposes instead sorting media into "content with verifiable proof of how it was made" and content without that proof.
  — [Google Security Blog](https://blog.google/security/pixel-android-trusted-images-c2pa-content-credentials/)
- **Samsung Galaxy S25:** credentials are applied only to images edited with Galaxy AI tools, not to all captures. In a CNET-sourced test, they showed on the S25 Ultra but not in Google Photos on an iPhone — [SoftwareSeni (secondary)](https://www.softwareseni.com/c2pa-adoption-in-2026-hardware-platforms-and-verification-reality/); [Yahoo/CNET via search summary](https://tech.yahoo.com/cameras/articles/iphone-17-cameras-googles-approach-124128004.html). Moderately verified (two secondary sources).
- **Cameras:** C2PA appears only in select models: Leica M11-P (an early adopter), and the Sony A1, A9 III and A7S III with a firmware update — [Digital Camera World](https://digitalcameraworld.com/news/will-youtubes-verification-tool-make-more-people-say-the-moon-landings-were-fake). **Nikon Z6 III:** a 2025 vulnerability let inauthentic images be combined with authentic ones and still carry a valid signature, and Nikon revoked the certificates — [handwiki Content Credentials](https://handwiki.org/wiki/Content_Credentials). UNVERIFIED (secondary sources only); it is a good "C2PA failure" anecdote but needs a primary confirmation.
- **Cloudflare:** described as the first major CDN to implement Content Credentials (Feb 2025). Cloudflare Images can preserve credentials through transformations if the site owner opts in — [SoftwareSeni](https://www.softwareseni.com/c2pa-adoption-in-2026-hardware-platforms-and-verification-reality/). One secondary source only.
- **LinkedIn:** displays a Content Credentials badge and provenance details on images with valid C2PA. There are reported bugs: date display errors, and the logo sometimes missing despite valid metadata — [SoftwareSeni](https://www.softwareseni.com/c2pa-adoption-in-2026-hardware-platforms-and-verification-reality/). UNVERIFIED on the bugs.
- **Google Gemini, Search and Chrome:**
  - Nov 2025: images from Nano Banana Pro (Gemini 3 Pro Image) carry C2PA, and a C2PA verification feature began rolling out in the Gemini app — [Google blog](https://blog.google/technology/ai/ai-image-verification-gemini-app/); [PetaPixel](https://petapixel.com/2025/11/21/you-can-now-ask-google-gemini-whether-an-image-is-ai-generated-or-not)
  - May 2026: verification expanded to Search and Chrome — [9to5Google](https://9to5google.com/2026/05/19/google-is-adding-ai-detection-for-photos-videos-and-audio-to-search-and-chrome/)
- **Anthropic (Aug 2026):** image files Claude generates (.png, .jpg, .svg) get a signed C2PA credential stating that Claude made or processed them. Anthropic says it will provide its own C2PA reader — [Anthropic](https://www.anthropic.com/news/claude-text-watermark)

**Stripping: the core weakness**
- **Washington Post test, Oct 22 2025:** a Sora video carrying Content Credentials was uploaded to 8 platforms.
  - **No platform kept the Content Credentials** or let users access them.
  - Only YouTube disclosed the video as AI, and that disclosure was hidden in the description.
  - TikTok and LinkedIn had promised C2PA labelling.
  - Sources: [AI Incident Database summary of the WaPo report](https://incidentdatabase.ai/reports/6301); [Fred Ritchin Substack](https://fredritchin.substack.com/p/major-platforms-are-not-labeling). Two secondary sources agree; I did not read the original WaPo article.
- Most distribution intermediaries still strip embedded metadata, so signed content often reaches viewers without its credential — [SoftwareSeni](https://www.softwareseni.com/c2pa-adoption-in-2026-hardware-platforms-and-verification-reality/)

**Open-source tooling (Content Authenticity Initiative, github.com/contentauth)**
- **c2pa-rs (Rust)** is the shared core for manifest processing, validation, signing and media formats — [CAI open-source docs](https://opensource.contentauthenticity.org/docs/introduction)
- **c2pa-python** (`pip install c2pa-python`, Python 3.10+) reads, validates and signs manifests — [CAI docs: c2pa-python](https://opensource.contentauthenticity.org/docs/sdk-repos/c2pa-python/)
- **c2pa-js** is a monorepo. For apps, use `@contentauth/c2pa-web` (browser, WASM) or `@contentauth/c2pa-node` — [CAI docs](https://opensource.contentauthenticity.org/docs/introduction)
- **c2patool** (CLI, latest seen 0.26.x on docs.rs) prints a JSON manifest report and can add or sign a manifest — [docs.rs c2patool](https://docs.rs/crate/c2patool/latest/source/docs/usage.md)
- **Truepic Lens SDK** signs on-device at capture with Content Credentials backed by Truepic's CA. It is **proprietary and binary-only**, not built on c2pa-rs — [Truepic](https://truepic.com/c2pa/capture)
- **ProofMode** (Guardian Project) supports C2PA and Content Credentials, and has a Rust crate with server-side C2PA signing plus device attestation (ProofSign) — [App Store](https://apps.apple.com/app/id1526270484); [docs.rs proofmode](https://docs.rs/crate/proofmode/0.8.2/source/README.md)

### Inferences
- **Hackathon build:** a "proof-of-human-capture" web or mobile app is feasible in 24 hours.
  - Capture a photo, audio clip or short "liveness" video in-browser.
  - Sign it server-side with c2pa-python or c2pa-node using a self-signed test certificate.
  - Verify it with c2pa-web.
  - A self-signed certificate will show as "untrusted" in public validators, so frame the demo as a prototype of the trust chain.
- Real hardware attestation (Android Key Attestation / Play Integrity) is achievable only on Android and is probably too slow to wire up in 24 hours. The team can describe it as the production path and cite Pixel 10's Assurance Level 2 design.
- The strongest pitch framing is Google's own: shift from "detect fakes" to "prove what's real". Absence of proof is the default state, not evidence of AI.

### Gaps
- No primary source confirmed the exact Cloudflare launch date, or the current state of LinkedIn and TikTok C2PA display, in 2026.
- No primary confirmation of Nikon's certificate revocation details.
- Exact current versions of c2pa-python and c2pa-js were not checked. Check PyPI and npm on the day.

---

## 2. Watermarking: SynthID, OpenAI/Anthropic text watermarks, Meta Seal, removal/forgery attacks, EU AI Act Art. 50

### Takeaway
Watermarks now ship at scale.
- SynthID has marked more than 10 billion items.
- Since the EU AI Act Art. 50 obligations began (Aug 2, 2026), Anthropic watermarks Claude text worldwide, and OpenAI watermarks ChatGPT and Codex text in the EU.

But every provider uses its own key, detectors are gated, and both academic and vendor tests show the marks can be removed. Paraphrasing removes text watermarks, UnMarker removes image watermarks, and watermark stealing can both forge and scrub them. Every vendor also states that a missing watermark does not prove human authorship.

### Cited Findings
**Google SynthID**
- **SynthID Detector portal (I/O, May 20 2025):**
  - Users upload a file and it checks for SynthID across image, audio, video and text.
  - More than 10 billion pieces of content had been watermarked by then.
  - It rolled out to early testers via a waitlist for journalists and researchers.
  - It detects only content from tools that use SynthID (mainly Google's), and Google admits it can be circumvented, "particularly in the case of text".
  - Sources: [Google blog](https://blog.google/technology/ai/google-synthid-ai-content-detector/); [TechCrunch](https://techcrunch.com/snippet/3009804/google-says-synth-id-has-been-used-to-watermark-over-10-billion-pieces-of-content); [Engadget](https://www.engadget.com/ai/synthid-detector-can-check-media-to-see-if-it-was-generated-with-googles-ai-tools-194002070.html)
- **Gemini app verification (Nov 2025):** users can upload an image and ask "Is this AI-generated?" to get a SynthID check. It works only for images generated or edited with Google AI — [Google blog](https://blog.google/technology/ai/ai-image-verification-gemini-app/); [PetaPixel](https://petapixel.com/2025/11/21/you-can-now-ask-google-gemini-whether-an-image-is-ai-generated-or-not). SecurityBrief reports SynthID verification has been used 50 million times — [SecurityBrief](https://securitybrief.co.uk/story/google-expands-ai-content-checks-across-search-chrome). UNVERIFIED (single source).
- **SynthID-Text is open source (Oct 2024, Apache-2.0)** and built into Hugging Face Transformers from v4.46 via `SynthIDTextWatermarkingConfig(keys=[...], ngram_len=5)` passed to `model.generate(...)`. It includes the Bayesian detector training code — [HF Transformers docs](https://huggingface.co/docs/transformers/main/en/internal/generation_utils); [c9group guide](https://c9group.dev/en/articles/synthid-text-watermarking-detection-guide). You can watermark your own open model (e.g. Gemma) and detect it with your own keys, but **you cannot detect Gemini output** with it, because Google's keys are secret — [c2paviewer SynthID explainer](https://c2paviewer.com/synthid)
- **Robustness of SynthID-Text (third-party):** reports that 58 of 59 detected texts lost the watermark after paraphrasing, and that the true positive rate fell from 0.998 to 0.498 under moderate paraphrase. These tests used the open-source MarkLLM re-implementation, not Google's production system — [search summary citing arXiv 2607.16010](https://arxiv.org/pdf/2607.16010v1) and [arXiv 2505.23814](https://arxiv.org/pdf/2505.23814). UNVERIFIED: I could not confirm which paper reports which figure.

**OpenAI**
- **2024:** OpenAI built a text watermark but held it back, partly over concern that users would switch to rivals that didn't watermark (WSJ report) — [TechCrunch, Oct 5 2026](https://techcrunch.com/2026/10/05/openai-will-start-watermarking-chatgpts-text-in-the-eu/)
- **Oct 5 2026 announcement:**
  - An invisible watermark on ChatGPT and Codex text, **EU only**, rolling out over the following weeks.
  - API: available worldwide for select models, **off by default**.
  - Method: "textGrain", a technical report co-written with UPenn and Yale, which uses a secret key to sort next-word predictions.
  - **Robustness:** replacing 10% of words with synonyms cut detection from about 92% to 66%. Short passages, math answers and translations are harder to detect.
  - The detector is limited at first to approved researchers and expert organizations.
  - "Does not prove human authorship."
  - Source: [TechCrunch](https://techcrunch.com/2026/10/05/openai-will-start-watermarking-chatgpts-text-in-the-eu/)

**Anthropic (published Aug 14 2026, updated Sep 1 2026)**
- Claude text watermarking is applied **globally**, because Anthropic lacks a "durable way to scope it by region".
- It is based on Google DeepMind's SynthID-Text approach (Nature 2024). It adds no hidden characters or extra tokens.
- The detection API is in **private preview** for regulators, law enforcement, media, fact-checkers, researchers and educational organizations.
- **Stated limits:**
  - It needs length and "doesn't work well on small samples".
  - Factual or code output carries a sparse mark or none.
  - Light edits probably won't remove it; a complete rewrite will.
  - It cannot distinguish "Claude wrote" from "Claude heavily edited", and does not confirm human authorship.
- There was broad user backlash over privacy and authorship.
- Sources: [Anthropic](https://www.anthropic.com/news/claude-text-watermark); [Axios](https://axios.com/2026/08/12/anthropic-claude-watermarks-ai-detection); [TechCrunch](https://techcrunch.com/2026/10/05/openai-will-start-watermarking-chatgpts-text-in-the-eu/)

**EU AI Act Article 50**
- Art. 50 obligations took effect **Aug 2, 2026**. Providers of generative AI systems must mark outputs in a machine-readable way.
- The voluntary Code of Practice on Transparency of AI-Generated Content has about 190 signatories, including OpenAI, Anthropic, Meta, Google and Microsoft. It accepts watermarking as a technique and commits signatories to provide detection systems.
- Art. 50(2) does not require open-sourcing the watermark.
- Sources: [arXiv 2609.09604 "Watermarks Without Verification"](https://arxiv.org/html/2609.09604v1); [TechCrunch](https://techcrunch.com/2026/10/05/openai-will-start-watermarking-chatgpts-text-in-the-eu/). The ~190 figure appears in a single source.

**Meta Seal (open source)**
- **Video Seal (Dec 2024):** open-source video watermarking, claimed robust to blur, crop and compression, with an optional hidden message — [TechCrunch](https://techcrunch.com/2024/12/12/meta-releases-a-tool-for-watermarking-ai-generated-videos/); [arXiv 2412.09492](https://arxiv.org/pdf/2412.09492)
- **Meta Seal umbrella (audio, image, video, text):** AudioSeal, Watermark Anything, Video Seal, PixelSeal and ChunkySeal (Dec 2025), plus WMForger, a black-box forging attack for red-teaming. MIT license — [Meta Seal](https://facebookresearch.github.io/meta-seal); [GitHub videoseal](https://github.com/facebookresearch/videoseal). The robustness claims are Meta's own.

**Attacks**
- **UnMarker (IEEE S&P 2025, Kassis & Hengartner, Waterloo):**
  - A universal, black-box, data-free, query-free attack on image watermarks that disrupts their spectral amplitudes.
  - It reduces the best detection rate on semantic watermarks to 43%, and removed 57–100% of watermarks depending on the scheme. HiDDeN and Yu2 were fully defeated.
  - It reached a **79% attack success rate against SynthID**, which **Google DeepMind disputes**.
  - Sources: [arXiv 2405.08363](https://arxiv.org/abs/2405.08363v2); [IEEE Spectrum](https://spectrum.ieee.org/ai-watermark-remover); [GitHub andrekassis/ai-watermark](https://github.com/andrekassis/ai-watermark); [Waterloo news](https://uwaterloo.ca/news/media/watermarks-offer-no-defense-against-deepfakes)
- **Watermark Stealing (Jovanović, Staab, Vechev, ICML 2024):** an attacker can **spoof (forge) and scrub** state-of-the-art LLM watermarks for under $50, with an average success rate above 80% — [PMLR](https://proceedings.mlr.press/v235/jovanovic24a.html); [arXiv 2402.19361](https://arxiv.org/abs/2402.19361); code at [eth-sri/watermark-stealing](https://github.com/eth-sri/watermark-stealing)
- **Vendor admissions:** a paraphrase or full rewrite removes text watermarks — [Anthropic](https://www.anthropic.com/news/claude-text-watermark); [TechCrunch/OpenAI](https://techcrunch.com/2026/10/05/openai-will-start-watermarking-chatgpts-text-in-the-eu/). Two independent vendor sources agree.

### Inferences
- Watermarks answer "did provider X's model touch this?", not "did a human make this?". There is no universal cross-vendor detector, and most detectors are gated (Anthropic, OpenAI) or Google-only.
- **Hackathon demo idea:** watermark text live with SynthID-Text in HF Transformers on a small Gemma model. Then let players try to "launder" it (paraphrase, translate, synonym swap) and watch the detector score collapse. This makes the "watermarks are fragile" finding tangible and fits the "explore the boundary" brief.
- Gemma-2-2b on CPU is slow; a free Colab or HF Space GPU would be needed (inference, not verified).

### Gaps
- No public API is available to students for detecting Claude, OpenAI or Gemini text watermarks, as all are gated or in waitlists.
- Independent quantitative robustness numbers for Meta's PixelSeal and Video Seal were not found.
- Exact current access status of the SynthID Detector portal in late 2026 was not confirmed. One source claims it is open to all; others say waitlist.

---

## 3. AI-text detectors: accuracy, false positives, bias, RAID, humanizers

### Takeaway
On long, unedited AI text, the best commercial detectors (Pangram, then GPTZero and Originality) achieve very low false positive rates in independent tests (UChicago/NBER 2025). Open-source classifiers are far worse, and zero-shot Binoculars is the best open option at low false positive rates. Accuracy collapses on short text (under 50 words), on humanized or paraphrased text, and on mixed human-AI text. Older detectors were also documented to be biased against non-native English writers.

### Cited Findings
**RAID benchmark (ACL 2024, arXiv 2405.07940)**
- It tested 8 open-source and 4 closed-source detectors, which were "easily fooled" by adversarial attacks, sampling strategies and unseen generators.
- The primary metric is accuracy at a fixed false positive rate. Many detectors had default false positive rates above 10%, and neural classifiers were never under 1%.
- Binoculars was significantly better than other detectors at low false positive rates.
- Sources: [arXiv 2405.07940](https://arxiv.org/html/2405.07940v2)
- **COLING 2025 GenAI Detection shared task (RAID test set):** Pangram and Leidos reached 99.3% accuracy without adversarial attacks and 97.7% with them, measured as TPR at 5% FPR — [arXiv 2501.08913](https://arxiv.org/html/2501.08913)

**Independent audit (Jabarian & Imas, UChicago BFI WP 2025-116 / NBER w34223, Sep 2025)**
- Compared Pangram, Originality.ai, GPTZero and an open-source RoBERTa model.
- Pangram had essentially zero false positives on medium and long passages.
- All three commercial tools kept false positives under 1%; RoBERTa had **30–78%**.
- GPTZero's false negative rate rose to about 50% on humanized text. Originality's false negatives were 10–40% depending on the model.
- All three tools degraded on passages under 50 words.
- Pangram was the only tool to meet a 0.5% false positive cap without losing accuracy.
- Sources: [BFI paper](https://bfi.uchicago.edu/wp-content/uploads/2025/09/BFI_WP_2025-116.pdf); [NBER](https://www.nber.org/system/files/working_papers/w34223/w34223.pdf); [Chicago Booth Review](https://www.chicagobooth.edu/review/2025/december/do-ai-detectors-work-well-enough-trust)

**Vendor claims**
- **Turnitin:** under 1% document-level false positive rate for documents with 20% or more AI writing, and about 4% sentence-level. Scores of 1–19% are not shown, to avoid false positives. 54% of false-positive sentences sit next to real AI text. These are company figures from 2023 with no independent verification — [Turnitin blog](https://turnitin.com/blog/understanding-false-positives-within-our-ai-writing-detection-capabilities.html); [Higher Ed Dive](https://highereddive.com/news/turnitin-false-positives-AI-detector/652356)
- **Pangram** claims a false positive rate of about 1 in 10,000. That is a vendor claim, partly supported by the UChicago audit above — [proofreaderpro review (secondary)](https://proofreaderpro.ai/blog/pangram-ai-detector-review)
- **GPTZero's own paraphrase benchmark:** AI recall of 93.5% for GPTZero, versus 57.3% for Originality and 50.2% for Pangram on paraphrased text. A vendor test — [GPTZero](https://gptzero.me/news/detecting-ai-humanized-text-how-gptzero-stays-ahead/)

**Bias against non-native writers (Liang, Yuksekgonul, Mao, Wu, Zou; Patterns 2023)**
- Seven detectors were tested on 91 human-written TOEFL essays: the average false positive rate was **61.22%**.
- All seven unanimously flagged 18 essays (19.8%), and **89 of 91 (97.8%)** were flagged by at least one detector.
- The same detectors were near-perfect on US 8th-grade essays.
- The cause is low perplexity of constrained vocabulary. Simple prompting both mitigated the bias and bypassed the detectors.
- Sources: [arXiv 2304.02819](https://arxiv.org/abs/2304.02819); [Stanford HAI](https://hai.stanford.edu/news/ai-detectors-biased-against-non-native-english-writers)

**Humanizers and evasion**
- The DAMAGE paper (GenAIDetect @ COLING 2025) tested 19 humanizer and paraphrasing tools; many existing detectors failed on humanized text — [arXiv 2501.03437](https://arxiv.org/html/2501.03437v1)
- A 2026 arXiv paper reports false negative rates above 96% for both Pangram and GPTZero after "Undetectable AI" humanization — [arXiv 2608.11256 (snippet)](https://arxiv.org/pdf/2608.11256). UNVERIFIED (snippet only). It conflicts with GPTZero's own claims of robustness to humanizers.
- On text co-written with an LLM: Binoculars catches 34% and the open Pangram model catches 94%; both are similar on fully AI-written RAID text — [search summary, 2026 arXiv paper](https://arxiv.org/pdf/2610.18151). UNVERIFIED (paper not opened).

**Open-source detectors**
- **Binoculars (Hans et al., ICML 2024):**
  - Zero-shot, no training data needed. It compares the perplexity of two related LLMs (Falcon-7B and Falcon-7B-Instruct) against a fixed global threshold.
  - Install with `git clone github.com/ahans30/Binoculars` then `pip install -e .`. There is an HF Space demo (tomg-group-umd/Binoculars).
  - Claims to outperform GPTZero.
  - Sources: [GitHub](https://github.com/ahans30/Binoculars); [arXiv 2401.12070](https://arxiv.org/abs/2401.12070); [HF blog](https://huggingface.co/blog/dmicz/binoculars-text-detection)
- **DetectGPT and Fast-DetectGPT** are metric-based methods that generalized "surprisingly well" across domains in RAID — [RAID](https://arxiv.org/html/2405.07940v2)

### Inferences
- Detection is a poor basis for a "prove you're human" product. False positives fall on exactly the wrong people (non-native writers, short text), and humanizers defeat it for a few dollars.
- **Game mechanic:** "Out-human the detector". Players write a short text and try to score "human" on Binoculars, or try to get an AI's text past it. This surfaces the false-positive and bias problem directly.
- Binoculars needs two 7B models (about 2×14 GB in fp16). It probably needs a GPU or quantized models, or the hosted HF Space. This is a practical constraint, inferred and not verified.

### Gaps
- No access was found to a free Pangram or GPTZero API tier; pricing and free-tier limits were not checked.
- No 2025–2026 replication of the Liang et al. bias study on current commercial detectors (e.g. Pangram) was found.

---

## 4. Image/video deepfake detectors and human detection ability

### Takeaway
Detectors that look great on academic benchmarks lose roughly half their AUC on real 2024 deepfakes (Deepfake-Eval-2024). Off-the-shelf open-source models are near coin-flip, with AUC at most 0.58. Commercial tools do better but do not match human forensic analysts. Ordinary humans are also near chance: about 48% on StyleGAN faces, 62% on Microsoft's quiz, and 0.1% perfect in iProov's test.

### Cited Findings
**Deepfake-Eval-2024 (Chandra et al., arXiv 2503.02857; CVPR 2026 Workshop)**
- 45 h of video, 56.5 h of audio and 1,975 images collected in 2024 from social media and detection-platform users, covering 88 websites and 52 languages.
- Open-source detectors' AUC drops by about **50% for video, 48% for audio and 45% for images** compared with academic benchmarks.
- The best off-the-shelf open-source AUC is 0.58, with many models around 0.5.
- Commercial detectors and fine-tuned models do better but still fall short of forensic analysts.
- Fine-tuning gains: +57.6% for video, +80.6% for audio, +15.6% for images.
- Dataset: GitHub nuriachandra/Deepfake-Eval-2024.
- Sources: [arXiv abstract](https://arxiv.org/abs/2503.02857); [CVPRW 2026 PDF](https://openaccess.thecvf.com/content/CVPR2026W/APAI/papers/Chandra_Deepfake-Eval-2024_A_Multi-Modal_In-the-Wild_Benchmark_of_Deepfakes_Circulated_in_2024_CVPRW_2026_paper.pdf)
- A follow-up shows a well-tuned simple baseline reaches 81% accuracy on Deepfake-Eval-2024 — [arXiv 2509.04150](https://arxiv.org/pdf/2509.04150)
- A later paper summarizes that "no commercial detector tested reached 90% accuracy" — [arXiv 2607.13234](https://arxiv.org/html/2607.13234v1). UNVERIFIED wording.

**Commercial tools**
- **Intel FakeCatcher (rPPG, "blood flow" in pixels):**
  - Intel claims 96% accuracy.
  - In a BBC test of about 12 Trump and Biden clips, it caught all fakes but one, yet **flagged several real videos as fake**. Pixelated video degrades the blood-flow signal, and it doesn't analyse audio.
  - Sources: [Intel](https://www.intel.com/content/www/us/en/newsroom/news/intel-introduces-real-time-deepfake-detector.html); [Advanced Television/BBC](https://www.advanced-television.com/2023/07/24/bbc-tests-intel-deepfake-detector); [PetaPixel](https://petapixel.com/2023/08/02/deepfake-detection-software-analyzes-a-persons-blood-flow). Cross-checked.
- **Reality Defender:** a public API and SDK (Python/JS), with an Aug 2025 launch via YC and Hacker News.
  - **Free tier (as of Nov 2026): 50 image scans per month, images only**; audio and video are paid.
  - Earlier docs said the free tier covered audio and image.
  - Sources: [Reality Defender API](https://realitydefender.com/api); [free-access post](https://realitydefender.com/insights/reality-defender-launches-free-access-to-deepfake-detection-api); [Biometric Update](https://www.biometricupdate.com/202508/reality-defender-expands-access-to-deepfake-detection-with-new-api-sdk); [docs](https://docs.realitydefender.com/sdks/quickstart.md)
- **Hive:** the AI-generated and deepfake detection API (image, video, audio) requires an API key. Free options are a web demo, the "Hive AI Detector" Chrome extension, and the @hive_ai bot on X. No free API tier was found — [Hive docs](https://docs.thehive.ai/docs/ai-generated-content-detection); [Chrome Web Store](https://chromewebstore.google.com/detail/hive-ai-detector/cmeikcgfecnhojcbfapbmpbjgllklcbi). Hive's image detector is also on NVIDIA's build.nvidia.com catalog — [NVIDIA](https://build.nvidia.com/hive/ai-generated-image-detection.md)
- **Sensity:** not researched (gap).

**Open-source image detectors on Hugging Face** (all self-reported, in-domain numbers)
- **Organika/sdxl-detector:** 98.1% validation accuracy; weaker on non-SDXL generators — [HF](https://huggingface.co/Organika/sdxl-detector)
- **Smogy/SMOGY-Ai-images-detector:** 98.2% in-domain, but only about 83% on Flux, 88% on SD and 76% on Imagen out-of-domain — [HF](https://huggingface.co/Smogy/SMOGY-Ai-images-detector)
- **umm-maybe/AI-image-detector:** an older base model — [HF](https://huggingface.co/umm-maybe/AI-image-detector)
- **LukasT9/flux-detector:** about 90%, Flux only, other generators unknown — [HF](https://huggingface.co/LukasT9/flux-detector)
- **Imagers/imager-1-pro:** 99.33% validation accuracy, trained without Flux — [HF](https://huggingface.co/Imagers/imager-1-pro)
- Detectors commonly fail on generators not seen in training — [Community Forensics, arXiv 2411.04125](https://arxiv.org/pdf/2411.04125v1.pdf)

**Human ability**
- **iProov (Feb 2025):** about 2,000 UK and US participants who were *primed* to look for fakes.
  - **Only 0.1% correctly identified all real and fake stimuli.**
  - People were 36% less likely to correctly flag a synthetic video than a synthetic image.
  - Confidence stayed above 60% regardless of accuracy.
  - Only 20% would report a suspected deepfake.
  - iProov is a biometrics vendor with a commercial interest in the conclusion.
  - Sources: [BusinessWire](https://www.businesswire.com/news/home/20250211131029/en); [TechRadar](https://techradar.com/pro/in-a-test-2000-people-were-shown-deepfake-content-only-one-of-them-managed-to-get-a-perfect-score); [The Next Web](https://thenextweb.com/news/can-you-detect-deepfakes)
- **Microsoft AI for Good "Real or Not" quiz (2025):**
  - About 287,000 image evaluations by about 12,500 people: **62% overall accuracy**.
  - 65% on human portraits, about 59% on landscapes.
  - The quiz is still live.
  - Sources: [arXiv 2507.18640](https://arxiv.org/html/2507.18640v1); [PC Gamer](https://pcgamer.com/software/ai/microsoft-study-suggests-folks-cant-tell-the-difference-between-real-and-ai-generated-images-about-62-percent-of-the-time-can-you-do-any-better)
- **Nightingale & Farid (PNAS 2022, StyleGAN2 faces):** **48.2% accuracy**, at chance. Synthetic faces were rated *more* trustworthy (4.82 vs 4.48) — [PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC8872790); [Lancaster](https://www.lancaster.ac.uk/news/ai-generated-faces-are-more-trustworthy-than-real-faces-say-researchers-who-warn-of-deep-fakes). (The "white faces judged more human" claim comes from a different 2023 study, Miller et al., "AI hyperrealism"; it was not verified here.)
- **Detect Fakes (MIT Media Lab → Northwestern Kellogg, Matt Groh):**
  - **PNAS 2022, 15,016 participants:** ordinary observers were about as accurate as the leading Deepfake Detection Challenge model but made different errors. Combining humans and the model helped, but wrong model hints reduced human accuracy.
  - **Nature Communications 2024 (political speech deepfakes):** humans were best, at about 74%, when shown audio plus video.
  - Sources: [Detect Fakes](https://detectfakes.kellogg.northwestern.edu/about); [MIT Media Lab](https://www.media.mit.edu/publications/deepfake-detection-by-human-crowds-machines-and-machine-informed-crowds/); [Kellogg Insight](https://insight.kellogg.northwestern.edu/article/how-to-spot-political-deepfakes)

### Inferences
- Neither humans nor open-source detectors are reliable on in-the-wild content. Building "detect the fake" as a security gate is weak; building it as a game or educational probe is strong, because the results are surprising and well documented.
- For a demo, the Reality Defender free tier (50 images per month) plus a local HF model gives a "human vs. machine vs. API" scoreboard on the same images.

### Gaps
- Sensity's current accuracy and access were not researched.
- No independent head-to-head benchmark of Hive vs. Reality Defender with numbers was found. The Deepfake-Eval-2024 full paper may name them; I read only the abstract.

---

## 5. Voice-clone detection: Pindrop, ASVspoof 5, open-source models, ElevenLabs, human ability

### Takeaway
Humans barely beat chance on modern voice clones. Berkeley (Sci. Reports 2025) found about 60% correct on "is this AI?", and listeners matched a clone to the real speaker's identity about 80% of the time. Automatic detectors are good in-domain but generalize poorly to unseen TTS. ASVspoof 5 baselines reached up to 36% EER; self-supervised (SSL) front-ends like wav2vec2 + AASIST do much better. ElevenLabs' free classifier detects only ElevenLabs audio.

### Cited Findings
- **Barrington, Cooper, Farid (Scientific Reports 2025):**
  - Listeners identified an AI voice correctly only about **60%** of the time, and judged a clone to be the same identity as its real speaker about **80%** of the time.
  - Short clips (under 20 s) were especially hard.
  - The clones were made with ElevenLabs instant cloning.
  - Sources: [arXiv 2410.03791](https://arxiv.org/abs/2410.03791v2); [UC Berkeley iSchool](https://www.ischool.berkeley.edu/news/2025/berkeley-researchers-discover-people-are-poorly-equipped-detect-ai-powered-voice-clones); [PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11958761/)
- Other studies report human accuracy of 73% (Warren et al.) and 70.4% (Mai et al.) with older TTS — [PMC12459763](https://pmc.ncbi.nlm.nih.gov/articles/PMC12459763/); [arXiv 2410.03791](https://arxiv.org/html/2410.03791v2)
- **ASVspoof 5 (2024 challenge, papers 2025–2026):**
  - 53 teams took part.
  - Generalization to unseen attacks is the persistent weakness, especially under closed training conditions.
  - The best closed-condition Track 1 system reached min a-DCF 0.28; SSL foundation models "considerably better" (open-condition best ~0.07, per one source).
  - Baselines had EERs up to 36.04%.
  - Neural codecs and compression make detection harder.
  - Some attacks are easy for humans but hard for machines, and vice versa.
  - Sources: [arXiv 2601.03944](https://arxiv.org/pdf/2601.03944); [ScienceDirect database paper](https://www.sciencedirect.com/science/article/pii/S0885230825000506); [alphaXiv 2408.08739](https://www.alphaxiv.org/abs/2408.08739)
- **Open-source models:**
  - **SpeechAntiSpoofingBenchmarks/W2V2-AASIST** (wav2vec2 XLS-R 300M + AASIST, MIT license) reports 11.22 on the In-the-Wild set and 38.57 on the CD-ADD neural-TTS set (likely EER %) — [HF](https://huggingface.co/SpeechAntiSpoofingBenchmarks/W2V2-AASIST)
  - The **DeepFense** HF org hosts hundreds of wav2vec2 and AASIST checkpoints, some gated — [HF DeepFense](https://huggingface.co/DeepFense)
  - AASIST and RawNet2 are the standard ASVspoof baselines — [ASVspoof 5 paper](https://arxiv.org/pdf/2601.03944)
- **ElevenLabs AI Speech Classifier:**
  - Free, no login, now labelled legacy. The newer Audio Detector, free for signed-in users, checks the ElevenLabs watermark first and then falls back to the classifier.
  - **It detects only ElevenLabs-generated audio.**
  - Self-reported 99% precision and 80% recall on unmodified audio, and over 90% accuracy after codec or reverb changes.
  - Sources: [ElevenLabs classifier](https://elevenlabs.io/ai-speech-classifier); [docs](https://elevenlabs.io/docs/product-guides/audio-tools/ai-speech-classifier); [blog](https://elevenlabs.io/blog/introducing-elevenlabs-ai-speech-classifier)
- **Pindrop (vendor figures):**
  - 2025 Voice Intelligence & Security Report (1.2 B calls): +680% YoY deepfake activity — [Pindrop PDF](https://www.pindrop.com/wp-content/uploads/2025/07/Voice-Intelligence-and-Security-Report-Report-June-2025.pdf)
  - Q4 2024 synthetic voice use up 173% vs Q1 — [Pindrop](https://pindrop.com/article/deepfake-fraud-could-surge/)
  - In an NPR test, Pindrop Pulse classified 81 of 84 samples correctly (96.4%) — [Pindrop/NPR](https://www.pindrop.com/article/npr-audio-deepfake-study/)
  - Claims up to 99% accuracy — [Biometric Update](https://www.biometricupdate.com/202405/pindrop-claims-up-to-99-accuracy-detecting-synthetic-voice-fraud-plaguing-call-centers)

### Inferences
- **Voice demo idea:** "Can you tell your teammate's voice from their clone?" Record a team member, clone them (ElevenLabs free tier), and let the audience guess. This replicates the Berkeley finding live. Show the W2V2-AASIST score alongside the human guesses.
- Do not rely on voice as a liveness or human proof factor: both humans and generic detectors fail on fresh TTS.

### Gaps
- No ASVspoof 2025 human-listener baseline numbers were found.
- Current ElevenLabs cloning free-tier limits and consent rules were not checked (cloning a teammate needs consent).

---

## 6. Proving humanness by *process* rather than artifact

### Takeaway
The industry is shifting from "detect AI in the output" to "record how it was made": keystroke and edit-history replays (Grammarly Authorship, GPTZero Writing Report, Google Docs history, Draftback) and self-declared or identity-verified labels (Authors Guild Human Authored, Not By AI). Process tools are opt-in and can be gamed by retyping AI text. Labels are honor-system.

### Cited Findings
- **Grammarly Authorship:**
  - It tracks writing as it happens and labels text as typed, pasted from a browser, pasted from an unknown source, AI-generated, or edited with Grammarly tools. It offers a step-by-step **replay**.
  - It works in Google Docs, MS Word (added Apr 2025) and Grammarly's editor.
  - It is opt-in, needs clipboard access, and the student controls sharing.
  - **Key limitation (beta FAQ):** anything typed is labelled "typed by a human". Distinguishing genuine typing from retyping is a "future" goal.
  - Sources: [Grammarly blog](https://www.grammarly.com/blog/product/grammarly-authorship/); [2025 update](https://www.grammarly.com/blog/academic-writing/grammarly-authorship-just-got-a-major-update/); [TAMIU FAQ PDF](https://www.tamiu.edu/distance/documents/grammarly-authorship-faqs.pdf); [TAMUCC instructor guide](https://www.tamucc.edu/dlai/resources/assets/documents/instructors-guide-to-grammarly-authorship.pdf)
- **GPTZero browser extension (formerly "Origin by GPTZero", now "GPTZero: AI Detection & Writing Replay"):**
  - Runs in Chrome, Edge and Firefox. Its Writing Report replays a Google Doc's history in time-lapse and assesses whether the typing pattern looks human. Originally marketed as letting writers "prove they created their own work".
  - It positions itself against Draftback, Brisk Replay, Grammarly Authorship and Turnitin Clarity.
  - No independent accuracy evaluation was found.
  - Sources: [GPTZero support](https://support.gptzero.me/articles/7001890416-what-is-the-google-docs-writing-report-for-origin); [Chrome Web Store](https://chromewebstore.google.com/detail/origin-by-gptzero-chatgpt/kgobeoibakoahbfnlficpmibdbkdchap); [GPTZero blog](https://gptzero.me/news/the-best-writing-replay-tool-for-teachers-that-isnt-draftback/)
- **Originality.ai** has a similar "Human Writing Report" Chrome extension — [Chrome Web Store](https://chromewebstore.google.com/detail/ai-detector-and-human-wri/kdngfaamkbbkdbemejnlkmjfpmndjdmb)
- **Authors Guild "Human Authored" certification:**
  - Beta for members in January 2025, later opened to the public; adopted by more than 6,000 writers.
  - Free for members, $10 per title for non-members.
  - Requires a signed agreement plus **third-party identity verification**. There is **no manuscript scan**; it is an honor system.
  - Minor AI (grammar and spell-check) is allowed.
  - The Guild found AI detectors unreliable in its own tests.
  - Sources: [Publishers Weekly](https://www.publishersweekly.com/pw/by-topic/industry-news/publisher-news/article/96967-authors-guild-rolls-out-human-authored-certification-program.html); [Gizmodo](https://gizmodo.com/books-written-without-ai-can-now-receive-new-human-authored-certification-2000557010); [Jane Friedman](https://janefriedman.com/my-concerns-about-the-authors-guild-human-authored-certification-and-their-comprehensive-response/)
- **"Not By AI" badges (launched March 13 2023):**
  - Variants: "Written / Painted / Produced By Human". The threshold is that content is at least 90% human-made.
  - No verification and no legal force; it is self-declared.
  - Copycats include "Proudly Human" and "Made by Human".
  - Sources: [Hackaday](https://hackaday.com/2024/02/17/a-badge-for-ai-free-content-100-human); [Gigazine](https://www.gigazine.net/gsc_news/en/20230317-not-by-ai-badges); [Simon Willison](https://simonwillison.net/2023/Mar/16/not-by-ai/)

### Inferences
- **Most promising hackathon angle:** "proof of process" combines keystroke dynamics (inter-key timing, revisions, pauses) with a signed C2PA-style manifest of the session. It is buildable in JS in hours: capture keydown and keyup events and edit operations, then hash and sign them.
- **Known attack:** an attacker can retype AI output, or use a typing-simulation bot. Grammarly admits it cannot yet detect retyping. The team should present how they'd score "human-like" revision patterns (thinking pauses, deletions, non-linear edits) and be honest that a determined bot can simulate them.
- Pairing process proof with identity (Authors Guild style) or device attestation (Pixel style) is the strongest design pattern found.

### Gaps
- No independent study measuring how well keystroke or replay tools distinguish human typing from retyped AI or bot typing was found.
- Google Docs version history used as evidence by students: no sourced study found (anecdotal only).

---

## 7. Existing human-vs-AI games and experiments, and their accuracy results

### Takeaway
Every large human-vs-AI guessing experiment lands near chance, or shows AI being judged *more* human than humans.
- Human or Not (2023): 68% correct overall.
- UCSD Turing tests: GPT-4.5 with a persona was judged human 73% of the time, more often than real humans.
- Microsoft Real or Not: 62%. StyleGAN faces: 48%. iProov: 0.1% perfect. Voice clones: about 60%.

These are proven, viral formats; Gandalf shows how to gamify adversarial human-vs-AI play.

### Cited Findings
- **AI21 "Human or Not" (April–May 2023):** a two-minute chat in which players guess human or bot.
  - **68% correct overall; 60% when the partner was a bot, 73% when it was a human.**
  - Scale: more than 10 M conversations from more than 1.5 M unique users in the first month; later framing says 15 M+ conversations and 2 M+ participants.
  - Sources: [arXiv 2305.20010](https://ar5iv.labs.arxiv.org/html/2305.20010); [AI21 blog](https://www.ai21.com/blog/human-or-not-results); [PR Newswire](https://prnewswire.com/news-releases/ai21-labs-human-or-not-the-largest-turing-test-to-date-finds-that-32-of-people-cant-tell-the-difference-between-a-human-and-ai-301838505.html)
- **UCSD Turing tests (Cameron Jones & Benjamin Bergen; turingtest.live platform):**
  - **NAACL 2024 ("Does GPT-4 pass the Turing test?"):** the best GPT-4 prompt passed 49.7% of games, vs humans 66%, ELIZA 22% and GPT-3.5 20% — [ACL Anthology](https://aclanthology.org/2024.naacl-long.290); [arXiv 2310.20216](https://arxiv.org/abs/2310.20216)
  - **2024 two-party test:** GPT-4 passed 54%, GPT-3.5 50%, ELIZA 22%, humans 67% — [arXiv 2405.08007](https://arxiv.org/abs/2405.08007v1)
  - **2025 three-party test ("Large Language Models Pass the Turing Test"):** **GPT-4.5 with a humanlike persona was judged human 73% of the time**, more often than the real humans. Without the persona: GPT-4.5 36%, LLaMa-3.1 38%. Reported as published in PNAS in May 2026.
  - Sources: [arXiv 2503.23674](https://arxiv.org/html/2503.23674); [UCSD Today](https://today.ucsd.edu/story/ai-can-seem-more-human-than-real-humans-in-a-classic-turing-test-study-finds); [TechXplore 2026](https://techxplore.com/news/2026-05-ai-human-real-humans-classic.html)
  - No independent replication of the three-party result — [The Conversation](https://theconversation.com/chatgpt-just-passed-the-turing-test-but-that-doesnt-mean-ai-is-now-as-smart-as-humans-253946)
- **Microsoft "Real or Not" image quiz:** 62% accuracy, still live (see section 4) — [arXiv 2507.18640](https://arxiv.org/html/2507.18640v1)
- **"Which Face Is Real" (Bergstrom & West, UW) and Nightingale & Farid:** 48.2% accuracy on StyleGAN2 faces — [PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC8872790)
- **Detect Fakes (Northwestern Kellogg):** PNAS 2022 (15,016 participants) found humans roughly as accurate as the best model; Nature Communications 2024 found about 74% on political speech videos with audio — [Detect Fakes](https://detectfakes.kellogg.northwestern.edu/about); [Kellogg Insight](https://insight.kellogg.northwestern.edu/article/how-to-spot-political-deepfakes)
- **iProov deepfake quiz (2025):** 0.1% perfect score — [BusinessWire](https://www.businesswire.com/news/home/20250211131029/en)
- **Lakera Gandalf** (gamified prompt injection: trick an LLM into revealing a password across about 7–8 levels of escalating guardrails; the final level uses Lakera Guard):
  - Lakera published Gandalf datasets on HF, e.g. Mosscap prompt injection under MIT license — [Lakera blog](https://lakera.ai/blog/who-is-gandalf); [HF dataset](https://huggingface.co/datasets/Lakera/mosscap_prompt_injection/blob/main/README.md)
  - Research paper "Gandalf the Red" — [arXiv 2501.07927](https://arxiv.org/html/2501.07927v3)
  - A Nov 2026 secondary guide reports gandalf.lakera.ai now redirects to play.lakera.ai/agent-breaker — [HackerDNA](https://hackerdna.com/blog/gandalf-ai). UNVERIFIED.
- **Voice:** Berkeley study, about 60% (section 5).

### Inferences
- A level-based game (Gandalf pattern) fits the "explore the boundary" brief, with each level showing one failure mode:
  - L1 "spot the AI face" (expect about 50%)
  - L2 "spot the cloned voice" (about 60%)
  - L3 "spot the AI chat partner" (persona LLM)
  - L4 "write text the detector believes is human"
  - L5 "remove the watermark"
  - Final reveal: "only cryptographic provenance survived, and even it was stripped by social platforms."
- Crowd data from the game itself (live accuracy vs. the published baselines) is a compelling demo metric.
- The "reverse Turing test" (the human must prove humanity to an AI judge) is an under-explored twist. The UCSD finding that AI can be judged *more* human than humans suggests humans might "fail" it, which gives the hackathon theme its punchline.

### Gaps
- NYT "Can you tell AI from human" quizzes and 2025–2026 viral Sora/Veo video quizzes were not researched (search did not cover them).
- turingtest.live current status and results dashboard were not verified.
- Gandalf player counts were not found.

---

## 8. Practical 24-hour toolkit (free APIs, open-source models, SDKs)

### Takeaway
Free and open, usable today:
- **Provenance:** c2pa-python, c2pa-web, c2patool.
- **Text watermarking:** SynthID-Text in HF Transformers.
- **Text detection:** Binoculars.
- **Image detectors:** HF models (Organika, SMOGY).
- **Audio:** W2V2-AASIST.
- **Watermark suites:** Meta Seal (Video Seal, AudioSeal).
- **Gated/limited:** Reality Defender (50 free images per month), Hive (demo and extension only), ElevenLabs classifier (its own audio only), Gemini app (Google-made only). Claude and OpenAI watermark detectors are researcher-only.

### Cited Findings
| Need | Tool | Access / limits | Source |
|---|---|---|---|
| Sign/verify provenance | c2pa-python (`pip install c2pa-python`, Py ≥3.10) | Open source; read, validate, sign | [CAI docs](https://opensource.contentauthenticity.org/docs/sdk-repos/c2pa-python/) |
| Verify in browser / Node | `@contentauth/c2pa-web`, `@contentauth/c2pa-node` | Open source | [CAI docs](https://opensource.contentauthenticity.org/docs/introduction) |
| CLI inspect/sign | c2patool | Open source (Rust) | [docs.rs](https://docs.rs/crate/c2patool/latest/source/docs/usage.md) |
| Capture-time signing SDK | Truepic Lens | Proprietary binary, license needed | [Truepic](https://truepic.com/c2pa/capture) |
| Capture-time signing (open) | ProofMode / ProofSign crate | Inspectable code, C2PA | [docs.rs](https://docs.rs/crate/proofmode/0.8.2/source/README.md) |
| Text watermark + detect (own model) | SynthID-Text in HF Transformers ≥4.46 | Open source, Apache-2.0; your own keys only | [HF docs](https://huggingface.co/docs/transformers/main/en/internal/generation_utils) |
| Image/video/audio watermark | Meta Seal (Video Seal, AudioSeal, Watermark Anything, PixelSeal) | MIT | [GitHub](https://github.com/facebookresearch/videoseal); [Meta Seal](https://facebookresearch.github.io/meta-seal) |
| Watermark attack demo | UnMarker code; eth-sri watermark-stealing | Open source | [GitHub](https://github.com/andrekassis/ai-watermark); [GitHub](https://github.com/eth-sri/watermark-stealing) |
| AI-text detection (open) | Binoculars (Falcon-7B pair) | Open source; GPU-heavy; HF Space demo | [GitHub](https://github.com/ahans30/Binoculars) |
| AI-image detection (open) | Organika/sdxl-detector; Smogy/SMOGY-Ai-images-detector | HF; weaker on unseen generators | [HF](https://huggingface.co/Organika/sdxl-detector); [HF](https://huggingface.co/Smogy/SMOGY-Ai-images-detector) |
| Deepfake API | Reality Defender | Free: 50 images per month (Nov 2026); Python/JS SDK | [RD API](https://realitydefender.com/api) |
| Deepfake API | Hive | API key; free web demo, Chrome extension, X bot | [Hive docs](https://docs.thehive.ai/docs/ai-generated-content-detection) |
| Audio spoof detection (open) | W2V2-AASIST; DeepFense checkpoints | HF, MIT (some gated) | [HF](https://huggingface.co/SpeechAntiSpoofingBenchmarks/W2V2-AASIST) |
| ElevenLabs-audio check | AI Speech Classifier / Audio Detector | Free; ElevenLabs output only | [ElevenLabs](https://elevenlabs.io/ai-speech-classifier) |
| Google-AI check | Gemini app / SynthID Detector | Google-made content only; portal waitlist | [Google](https://blog.google/technology/ai/ai-image-verification-gemini-app/) |
| Benchmark data | Deepfake-Eval-2024 (GitHub nuriachandra); RAID dataset; Lakera Gandalf datasets | Open | [arXiv](https://arxiv.org/abs/2503.02857); [RAID](https://arxiv.org/html/2405.07940v2); [HF](https://huggingface.co/datasets/Lakera/mosscap_prompt_injection) |

### Inferences
- **Lowest-risk stack for 24 h:** a Next.js or Flask app, with c2pa-python for signing and c2pa-web for verifying, browser APIs (MediaRecorder, keystroke events) for capturing "human process" signals, and one hosted detector API (Reality Defender free tier) plus one HF model run via the HF Inference API or a Space for the "machine judge".
- Avoid making 7B-model inference (Binoculars, SynthID on Gemma) a critical path unless the team has a GPU. Pre-compute demo outputs as a fallback.
- **Pitch framing backed by evidence:**
  - Detection is a losing arms race: Deepfake-Eval-2024 AUC roughly halves, humanizers defeat text detectors, UnMarker and watermark stealing remove marks.
  - Watermarks are vendor-specific and fragile.
  - Provenance works only when signed at capture **and** preserved (the WaPo test shows platforms strip it).
  - So "prove you're human" should focus on **signed process + device attestation**, not artifact inspection.

### Gaps
- Free-tier limits for GPTZero, Pangram, Originality and Sensity APIs were not checked.
- HF Inference API availability for specific detector models was not verified. Some may need a dedicated Space.
- License and terms for using Reality Defender and Hive in a public hackathon demo were not reviewed.
