# Proteek // Portfolio

I'm Proteek Kumar Sanyal, an AI Solutions Analyst | Business & Systems Analyst | Data Analyst based on the Gold Coast, QLD, with 6 years of experience. This is my portfolio site. You start by picking a lens, and each lens shows the part of my work that matters to you. It's a static site on GitHub Pages: plain HTML, CSS and JavaScript, with no framework.

Live site: https://proteek-dev.github.io/portfolio/

## Lenses

| Lens | Page | What it shows |
|---|---|---|
| Visitor | `visitor.html` | The short version |
| Recruiter | `recruiter.html` | The 30-second read |
| Partner | `partner.html` | Case studies and how I work |
| Ask Me | `ask.html` | Questions, answered from my CV |

`looker.html`, `developer.html` and `persona.html` are redirect stubs for the old lens URLs. `404.html` catches any other missing page and links to the four lenses.

## How content works

Facts that appear on more than one page live in `data/profile.json`: contact details, the lens list, roles, skills, projects and writing.

`tools/build.py` reads that file and writes the shared blocks into the HTML. Each block sits between markers:

```html
<!-- @gen:topbar -->
...generated HTML...
<!-- @end -->
```

Don't edit text between the markers by hand. To change a fact:

1. Edit `data/profile.json`.
2. Run `python3 tools/build.py`.
3. Commit the JSON and the regenerated files together.

The build also updates the shared fields at the top of `assets/persona.json`, which the Ask Me guide reads. It uses only the Python standard library, and the output is plain HTML, so every page reads fully with JavaScript turned off.

`python3 tools/build.py --check` exits with an error and prints a diff if any page is out of date. The GitHub Actions workflow in `.github/workflows/check.yml` runs it on every push and pull request to `main`, along with `python3 tools/build_kb.py --check` and a JSON validity check. GitHub Pages deploys from `main` as before.

## How the AI works

The Ask Me page answers in two layers.

1. **Layer 1, always on.** `assets/js/ai/answer.js` searches a prebuilt index of my knowledge base (`knowledge/kb.md` and `knowledge/approved.md`) and answers in my own words from it. Search is BM25. Once the page is idle, a small embedding model (all-MiniLM-L6-v2, about 37 MB) also helps it match reworded questions. A pasted job ad gets my level for each skill it names, read straight from the index.
2. **Layer 2, the in-browser model.** A small language model (Qwen2.5-1.5B) that runs on the visitor's own GPU through WebLLM. It only rewrites a layer 1 answer in a friendlier voice, or answers a general question in a few sentences. Every reply is checked against the layer 1 answer. If any check fails, the layer 1 answer is shown instead.

**Honesty rule.** The guide only says what I've written about myself. When the index has nothing it's confident about, it says "I haven't written about that yet" and offers to send me the question. Salary, notice period and similar topics get a fixed reply with my email. The model may not add a fact, number, name or tool that isn't in the answer it rewrites.

**Approval loop.** An unanswered question gets a "Send this question to Proteek" button. It opens the visitor's own mail app with the question filled in, and nothing is sent unless they send it. When I've written an answer, I add it to `knowledge/approved.md`, rebuild the index and push. From then on the guide answers from my approved text.

**Everything is served from GitHub Pages.** The index, the embedding vectors, the embedding model and its runtime are files in this repository, under `assets/ai/` and `assets/vendor/`. Questions stay in the browser. A returning visitor's last job ad and questions are kept in their own browser's localStorage, and "Forget me" clears them. The in-browser model is the one exception: when it's on, its weights download from Hugging Face by default.

**The in-browser model is built but switched off.** `AI_ENABLED` is `false` in `assets/js/ai/config.js`, so its switch never shows. To turn it on:

1. Set `AI_ENABLED = true` in `assets/js/ai/config.js`, then commit and push.
2. The "Try the in-browser AI" switch now shows on browsers with WebGPU and 16-bit float support. Nothing downloads until a visitor turns it on. The first time, that's about 880 MB from Hugging Face and GitHub, cached by the browser after that.
3. To serve the model from this site instead, follow `assets/models/README.md` and set `MODEL_HOST = "pages"`.

**Rebuilding the index.** After editing `knowledge/kb.md` or `knowledge/approved.md`:

```bash
python3 tools/build_kb.py          # writes assets/ai/kb-index.json
python3 tools/build_kb.py --embed  # refreshes assets/ai/kb-embeddings.json (needs Node 18 or later)
```

Commit both files. The build stops while `kb.md` still has `[Draft]`, `[Assumed]` or `[Check]` markers. CI runs `python3 tools/build_kb.py --check`, which needs only Python. It hashes each chunk with SHA-256 and compares that with the hash stored beside its vector, so it never runs Node or the model.

## Run locally

```bash
python3 -m http.server 3000
```

Then open http://localhost:3000. The 404 page uses `/portfolio/` paths, so it only renders correctly on GitHub Pages.

## File structure

```
portfolio/
├── index.html              # Landing page: pick a lens
├── visitor.html            # Visitor lens
├── recruiter.html          # Recruiter lens
├── partner.html            # Partner lens: case studies
├── ask.html                # Ask Me lens: scripted guide
├── 404.html                # Not-found page for GitHub Pages
├── looker.html             # Redirect stub to visitor.html
├── developer.html          # Redirect stub to partner.html
├── persona.html            # Redirect stub to ask.html
├── data/
│   └── profile.json        # Shared facts, the source for generated blocks
├── knowledge/
│   ├── kb.md               # The long version of my CV, the Ask Me guide's source
│   └── approved.md         # Answers I've approved for questions visitors sent
├── tools/
│   ├── build.py            # Writes the generated blocks; --check for CI
│   ├── build_kb.py         # Builds the Ask Me index from knowledge/; --check for CI
│   └── embed_chunks.mjs    # Embeds the index chunks (Node, run by build_kb.py --embed)
├── .github/workflows/
│   └── check.yml           # Runs build.py --check and validates the JSON
└── assets/
    ├── Proteek_Sanyal_Resume.pdf
    ├── persona.json        # Ask Me questions and answers
    ├── css/
    │   ├── base.css        # Tokens, layout, focus and skip link
    │   ├── index.css       # Landing page and cubes
    │   ├── mode.css        # Lens page styles and accents
    │   └── ask.css         # Ask Me layout
    ├── js/
    │   ├── motion.js       # Shared checks: reduced motion, touch, hidden tab
    │   ├── app.js          # Fades a lens page in after a cube click
    │   ├── index.js        # Opening a lens: the card grows to fill the screen
    │   ├── ask-engine.js   # Ask Me matching, works in the browser and Node
    │   └── ai/             # Ask Me: retrieval, answers, job ads, memory, in-browser model
    ├── ai/                 # kb-index.json and kb-embeddings.json, built by build_kb.py
    ├── vendor/             # Transformers.js, the embedding model and WebLLM, served from here
    ├── models/             # Optional self-hosted weights for the in-browser model (not in git)
    └── img/
        ├── favicon.svg
        ├── og-image.jpg            # Link preview image
        ├── portrait-256.webp       # Landing page avatar
        ├── portrait-480.webp       # Visitor portrait, small
        ├── portrait-960.webp       # Visitor portrait, large
        └── portrait-960.jpg        # Visitor portrait, JPG fallback
```

## Accessibility and motion

- The site follows the system light or dark setting. Text colours come from tokens in `base.css` that reach WCAG AA contrast in both themes. `python3 .claude/contrast-check.py` checks every page in each.
- Every link, button and input shows a visible focus ring in the page's accent colour. Each page has a skip link to the main content.
- The landing cubes are buttons, so Enter and Space work the same as a click.
- With reduced motion turned on, the cubes don't tilt, buttons don't scale on press, and opening a lens is a short cross-fade.
- With reduced transparency or increased contrast turned on, the nav bar is solid. Increased contrast also outlines cards and buttons.
- Animations stop while the tab is hidden.
- Opening a lens grows the tapped card to fill the screen on a spring while the landing page recedes.

## Contact

- Email: proteeksanyal1994@gmail.com
- Phone: +61 481 709 247
- LinkedIn: https://www.linkedin.com/in/proteeksanyal/
- GitHub: https://github.com/proteek-dev
- Medium: https://proteeksanyal.medium.com
