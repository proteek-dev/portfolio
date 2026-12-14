# What I Know: AI Knowledge Base

Oct 20, 2026 · @Proteek

## How to use this document

This is everything the AI version of me answers from. The CV is the short version; this is the long one. If it isn't written here, the AI says it hasn't been told and passes the question to me.

Rules while writing:

- **First person, the way I'd say it in an interview.** The AI copies the voice it reads.
- **Everything here is public.** Anything written can end up in an answer. No client data, internal system names, colleagues' names or figures I couldn't defend in an interview.
- **One project per section, same headings every time.** The AI finds answers by matching passages, so consistent headings keep projects from blurring together.
- **Specific beats impressive.** Tool names, versions, sizes, what broke, what I'd change. A vague answer is the one recruiters stop trusting.
- **Leave a heading empty rather than guess.** An empty heading tells the AI to say it doesn't know.

The headings for every project:

1. Context and my role
2. The problem
3. Tools, and why I chose them
4. Decisions and trade-offs
5. What went wrong and how I fixed it
6. Findings and results
7. What I'd do differently
8. Skills this shows (skill, and how strong: I'm strong in this / I've worked with this / I've worked with it briefly)

The three personal projects are filled in from the case studies, Medium write-ups and repos. Italic lines in them are gaps or points to confirm. The work projects and later sections are yours to write.

**Clients.** The AI always names my employer first. Clients come second, as the client I was placed with: "At Infinite Computer Solutions, I worked for their client GE HealthCare."

## SEQ Transit AI

Personal project, started in late June 2026, written up in August 2026. [Code](https://github.com/proteek-dev/Transit-AI) · [Write-up](https://proteeksanyal.medium.com/should-i-leave-now-building-a-weather-app-for-my-commute-a85a3ef9b6ab)

### Context and my role

I built this on my own, end to end: data collection, infrastructure, modelling and the product. I commute between the Gold Coast and Brisbane, and it started because I got tired of standing at a platform that said "arriving now" for eleven minutes.

The idea is a weather app for your commute. Journey planners are good at what exists and bad at what's actually going to happen. A weather app gives you the chance of rain so you know to take an umbrella. I wanted the same for transport: "Your bus is running 10 minutes late. Leave by 8:47 and you'll reach Broadbeach by 9:23." It doesn't compete with Google Maps on finding routes. It adds a confidence signal to a route that already exists.

### The problem

TransLink publishes monthly on-time performance by mode (at the time, train 93.2%, bus 89.7%, tram 95.8%), but no stop-level or trip-level delay history. The average hides which routes, times of day and stops drag the number down. That data doesn't exist publicly, so the only way to get it was to record it myself, starting as early as possible, because every day not collected is history I can't get back. I collected the delay data myself. An archiver on EC2 polls TransLink's GTFS-Realtime feeds every 5 minutes and stores them in S3, so the SEQ Transit delay data comes from TransLink's own live feeds. That gave me 156 million rows across 46 days.

### Tools, and why I chose them

Pipeline: TransLink GTFS-Realtime and static feeds → an archiver on EC2, running as a systemd service every 5 minutes → S3, partitioned by date → feature pipeline and XGBoost training on my own machine → model files back to S3 → the live app.

- **A small EC2 instance (t4g.small) only archives.** Training happens locally against the full dataset. That kept costs to a few dollars a month and let me change the model without touching the thing collecting data around the clock.
- **XGBoost** regressor predicting delay in minutes, with categorical support for stops and routes.
- **Front end:** I first planned React, Vite and Tailwind with a separate API, then switched to Streamlit, which got the app deployed in a single session with map stop pickers, real route shapes, multi-leg transfers and the confidence layer. That first phase worked, but the app ran out of memory on the Streamlit server once deployed, so I moved it to AWS: a FastAPI back end with a Leaflet map, served through CloudFront.

*To add: why XGBoost over other models.*

### Decisions and trade-offs

- **Build the sensor first.** The archiver polls every 5 minutes, including the tram endpoints the combined feed leaves out. That gave me 156 million rows across 46 days.
- **Never let a degraded prediction look confident.** XGBoost handles a stop or route it hasn't seen without an error. It quietly returns a worse number. So when an input is unfamiliar, the app keeps the prediction but forces the confidence label to Low. A flagged low-confidence prediction is better than a clean-looking number that's wrong.
- **Separate collection from training,** so experiments never put the archive at risk.
- **Ferry is excluded on purpose.**

### What went wrong and how I fixed it

- **A laptop isn't infrastructure.** The first collector ran on my Mac and silently stopped whenever it slept or locked. No crash, no alert, just gaps. Moving it to an always-on EC2 instance removed that whole class of bug.
- **The same timezone bug, twice.** A wrong clock assumption mislabelled dates once in the archiver and again months later in the cloud deployment. Two systems, same root cause.
- **Memory ran out twice,** once while collecting and once training on the full dataset. Both were fixed by processing data in smaller chunks that can resume.
- **Schedule data isn't stable.** TransLink's route identifiers change format between schedule updates, and trams run on separate real-time feeds. I had to design for both instead of assuming them away.

### Findings and results

Test MAE of 1.957 minutes against a 2.486-minute naive baseline, a 21.3% improvement. The app takes a From and To stop and returns direct or multi-leg trips across bus, rail and tram, a leave-by time, and a High, Medium or Low confidence label.

The interesting story in the data is the variance, not the average: some routes and time windows sit well below the headline on-time figure.

I also compared it with Google Maps on the same tram trip. Google showed crowd-reported delays; my model predicted about a minute from historical patterns. Neither was wrong: one is what riders report now, the other what that route has done before at that time and day. Combining the two is what the confidence layer is meant to do.

*To add: specific routes, times or stops that were worst.*

### What I'd do differently

Next, in order of impact:

- Improve the confidence layer, choosing the next features by looking at where the model is actually wrong.
- Blend live delay into the production prediction; that's the next model version.
- Add historical weather to see whether it explains delay the model currently misses.
- Tram data is still thin, so tram predictions carry lower confidence until more is collected.

### Skills this shows

| Skill | How strong |
| --- | --- |
| Python, pandas | I'm strong in this |
| XGBoost | I'm strong in this |
| Building data collection pipelines | I'm strong in this |
| AWS EC2, S3, CloudFront | I've worked with this |
| FastAPI | I've worked with this |
| Leaflet | I've worked with this |
| Streamlit | I've worked with this |
| Docker | I've worked with this |
| GTFS-Realtime data | I've worked with this |
| React, Vite, Tailwind | I've worked with it briefly |

*Check these tiers; they're my first guess.*

## Automated Scheme Research Tool

Personal project, written up in January 2025. [Code](https://github.com/proteek-dev/ASRT) · [Write-up](https://proteeksanyal.medium.com/end-to-end-llm-projects-using-langchain-openai-huggingface-and-faissv-3a00ce01a273)

### Context and my role

I built this on my own, end to end: loading, embeddings, retrieval, question answering and the chat interface.

*To add: what made me start it.*

### The problem

Government schemes often go unused because the details are hard to reach. They sit in long PDFs and web articles. Working out the benefits, who is eligible, how to apply and which documents you need means reading all of it, which is slow, easy to get wrong, and out of reach for many of the people the schemes are for.

### Tools, and why I chose them

How it works:

1. You give it scheme URLs, typed in or as an uploaded .txt file.
2. LangChain's UnstructuredURLLoader pulls the text from web pages and PDFs. It coped with inconsistent page layouts, which was the messiest part.
3. SentenceTransformers (all-MiniLM-L6-v2) embeds each document. It's light enough for real-time search and accurate enough for this job.
4. FAISS indexes the embeddings. The index and documents are saved to faiss\_store.pkl, so pages already processed aren't indexed again.
5. A question is embedded the same way, FAISS returns the closest document, and DistilBERT (distilbert-base-cased-distilled-squad) extracts the answer from it.
6. The Streamlit chat shows the answer, the source URL and a short summary, and keeps the chat history for the session.

There's an optional OpenAI path, using OpenAI embeddings and a GPT model to answer, for anyone with a paid key.

Stack: Python, Streamlit, LangChain, sentence-transformers, transformers, faiss-cpu, BeautifulSoup, OpenAI (optional).

### Decisions and trade-offs

- **Free models first.** Hugging Face by default, OpenAI only as an upgrade. A tool that needs a paid API key isn't much use to the organisations that need it most, and it kept running costs at zero.
- **Extract the answer, don't generate it.** DistilBERT returns a span of the source text, so the answer can't contain anything the page doesn't say. The cost is shorter answers that can't combine information from several places.
- **One best document per question.** Simple and fast, but it misses answers spread across documents.
- **Show the source with every answer.** The user can check the original page instead of trusting the tool.
- **Keep the index on disk.** Re-running on the same URLs costs nothing.

### What went wrong and how I fixed it

Web pages came in very different shapes, so getting clean text out of them was harder than the modelling. LangChain's document loaders handled most of that.

*To add: anything else that broke, and what I did.*

### Findings and results

A working end-to-end retrieval pipeline that runs entirely on free models. It met every acceptance criterion I set: it runs in the browser, takes URLs typed in or uploaded as a file, processes them with LangChain, builds free embeddings, retrieves with FAISS, answers questions, shows the source URL and a summary, and saves the index locally.

The same pattern works for internal documents such as policies, procedures and training material.

### What I'd do differently

Planned next: sort schemes by topic (health, education and so on), use a proper summarisation model instead of the first 200 characters, and let new URLs update the index without rebuilding it.

What I'd change in the code itself:

- Split pages into chunks before embedding. Whole pages are embedded now, so a long page is matched on its overall topic rather than the passage that answers the question.
- Retrieve several passages, not just the single closest one.
- Replace the pickle file used to save the index. Pickle isn't safe to load from an untrusted source.

### Skills this shows

| Skill | How strong |
| --- | --- |
| Python | I'm strong in this |
| Retrieval-augmented generation (RAG) | I've worked with this |
| LangChain | I've worked with this |
| FAISS and vector search | I've worked with this |
| Hugging Face Transformers, SentenceTransformers | I've worked with this |
| Extractive question answering (DistilBERT) | I've worked with this |
| Streamlit | I've worked with this |
| OpenAI API | I've worked with it briefly |

*Check these tiers; they're my first guess.*

## Maternal Health and Early Outbreak Warning

Personal project, open source, written up in October 2025. [Code](https://github.com/proteek-dev/Maternal-Health-Early-Warning) · [Write-up](https://proteeksanyal.medium.com/building-ai-for-maternal-health-early-outbreak-warning-open-source-mvp-b2aaf83bc8e3)

### Context and my role

I built this on my own after reading the UNCTAD 2021 white paper on AI for Good. I wanted a minimal prototype anyone could run locally, simple enough for one developer, an NGO or a researcher to pick up and extend.

*To add: what in the white paper made me pick these two problems.*

### The problem

Maternal complications such as preeclampsia and infectious disease outbreaks are both early-warning problems: caught in time, they save lives. But in many regions clinical staff are stretched thin, data collection is fragmented and infrastructure is limited, so the warning signs get missed.

### Tools, and why I chose them

The app has two parts.

- **Maternal risk screen.** A health worker enters age, blood pressure, haemoglobin, gestational age and prior history. A logistic regression model (scikit-learn) returns a risk probability and a High or Low label, and the screening is saved.
- **Outbreak early warning.** Daily reports of fever, cough and diarrhoea by location, from a form or an uploaded CSV. For each location and day, it compares the count with the rolling average and standard deviation and computes a z-score. A high z-score flags a possible outbreak. The rolling window is adjustable, which sets how sensitive it is.

A Streamlit app holds four pages: Maternal Risk, Outbreak Dashboard (trend lines and anomaly bars per clinic), Data Upload, and Admin (train the model, generate synthetic data, reset the database). SQLite stores three tables: patients, symptoms and alerts. Alerts are a logging stub for now, with Twilio and SendGrid settings prepared.

Stack: Python, scikit-learn, pandas, NumPy, Streamlit, SQLite, Matplotlib.

### Decisions and trade-offs

- **Logistic regression and z-scores, nothing more sophisticated.** In a clinic, a health worker has to be able to see why a case was flagged. Both methods can be explained in a sentence.
- **Lightweight on purpose.** It runs on a laptop or low-cost cloud, because that's the infrastructure these settings have.
- **Easy to swap parts.** Models and data sources are separate modules, so a better model or real data can replace the defaults.
- **Synthetic data only.** I didn't use real patient data for a prototype.
- **Explicit about what it isn't.** The README says it's for research and demonstration, not a medical device, not clinically validated, and not for patient care without regulatory approval. Being clear about that boundary mattered more than the model.

### What went wrong and how I fixed it

*To add.*

### Findings and results

A working, documented prototype: both models, the four-page dashboard and the database run end to end on synthetic data. Because the data is synthetic, I don't quote accuracy figures for it.

*To add: anything the synthetic runs showed, for example how the window size changed what got flagged.*

### What I'd do differently

Before anyone takes this further:

- Encrypt data, hash identifiers and test for bias across groups.
- Train the risk model on real de-identified data. Possible sources: WHO Global Health Observatory, UNICEF maternal health statistics, Demographic and Health Surveys, local clinic systems.
- Add SHAP or LIME so each risk score comes with its reasons.
- Send real alerts by SMS or email.
- Try stronger outbreak methods such as Prophet or Bayesian models, and compare them with the z-score baseline.
- Package it with Docker, deploy it, and add an API or mobile app for health workers to enter data.

### Skills this shows

| Skill | How strong |
| --- | --- |
| Python, pandas, NumPy | I'm strong in this |
| scikit-learn, logistic regression | I'm strong in this |
| Anomaly detection (z-scores, rolling statistics) | I've worked with this |
| Streamlit | I've worked with this |
| SQLite | I've worked with this |
| Synthetic data generation | I've worked with this |
| Responsible AI documentation (limits, privacy, bias) | I've worked with this |

*Check these tiers; they're my first guess.*

## Work projects

The code belongs to the employers, so these have no links. Write only what I'd say in an interview. Fill each line after the colon.

### City of Gold Coast · Data Analyst · Jun 2025 to now

**Context and my role.** I build dashboards and analysis for council departments, but the job reaches well beyond the dashboard. Building one properly is partly data engineering, so I work closely with the data engineering team on the data and the model underneath. I also work with the data science team on modelling and Python scripts in the Lakehouse. In practice I sit between the departments asking the questions, the data engineering team and the data science team.

**The problem.** Departments come with questions their data could answer, but a request is easy to misread. What someone asks for first is often not what they need, and a dashboard built on the wrong reading wastes everyone's time.

**How I work on a dashboard:**

1. Go through the data first, to see what exists and what state it's in.
2. Sit with the data engineering team and agree which semantic model fits. That decision tells me what the dashboard can and can't show.
3. Meet the client to gather their requirements, and turn them into a prioritised list of questions the dashboard has to answer.
4. Build a dummy dashboard or a draft analysis first, before the real build.
5. Run back-and-forth question sessions on the draft until we agree on what it should show.
6. Build the real thing in Power BI on Fabric, validate and reconcile the numbers against the source systems, and document the definitions and business rules so it still makes sense after I've moved on.

**Tools, and why I chose them.** Power BI with DAX and Power Query for the dashboards, Microsoft Fabric for the Lakehouse, pipelines and semantic models, Python for analysis, automation and Lakehouse scripts, SharePoint, and Power Automate.

SharePoint is the council's shared storage, where files and work in progress are kept. I use Power Automate in my own workflow to automate data pipelines and repetitive steps. That cuts human error, makes the work faster, and means a refresh doesn't depend on a deadline or on a client chasing it.

**Decisions and trade-offs.**

- **Agree the semantic model with data engineering before designing anything.** The model sets what's possible, so designing first means redesigning later.
- **Show a draft before building.** A rough version gets the misunderstandings out early, when they're cheap to fix. It's the most systematic way I've found to get to the right result.
- **Turn requirements into prioritised questions.** A dashboard that answers the top questions well beats one that tries to show everything.

**Working with data science.** The council holds a lot of data that could support predictions or deeper analysis, depending on what a client needs. That's the direction the data science team is taking, and I work with them on modelling and Python scripts in the Lakehouse. There where my expertise in machine learning and identiying data leaks from previous work experience comes in handy.

*To add: one or two of those modelling pieces, at the level you could describe in an interview.*

**What went wrong and how I fixed it.** Requirements that were misread or misunderstood, which is why I now start every piece of work with a draft and a question session. I was given a requirement with a specific scope to deliver. While working and identifying few major blocks in the data, I informed the customer about the issue, as it might take time to deliver. Customer misread the information as there is no data avialable and try to get or fix it. I chipped in to clearify and mentioned that this is work handled by Data Engineering team, and I would be guiding them how i want the data to be as there is nothing on their part which can be done. It it only the delivery issue. Customer agreed on the new timeline, and the solution was delievered.

**Findings and results.** *To add: two or three dashboards or analyses (department, the question it answered, what decision changed), without confidential figures.*

**What I'd do differently.** *To add.*

**Skills this shows.**

| Skill | How strong |
| --- | --- |
| Power BI, DAX, Power Query | I'm strong in this |
| Microsoft Fabric (Lakehouse, semantic models) | I'm strong in this |
| Requirements gathering and stakeholder work | I'm strong in this |
| Python | I'm strong in this |
| Data validation and reconciliation | I'm strong in this |
| SharePoint | I've worked with this |
| Power Automate | I've worked with this |

*Check these tiers; they're my first guess.*

### ICI · Data Engineer · Mar to May 2025

**Context and my role.** ICI runs a media and marketing analytics platform; clients included Flight Centre and ASUS. I was brought in to write R scripts, improve existing dashboards, build pipelines for data management, and make sure the data reaching the dashboards was up to date and correct. It was a short role, about three months.

**The problem.** Campaign data arrived from about a dozen marketing channels, each in its own shape, and was being consolidated by hand. That was slow, and errors flowed straight into client reporting.

**Tools, and why I chose them.** R scripts for processing. SQL for transformations, and CSV or API exports from channels such as Google Ads and Meta.&#32;

**Decisions and trade-offs.**

- Replace manual consolidation with automated collection and processing pipelines.
- Build validation and quality checks so campaign reporting stayed trustworthy across sources.
- Map every channel to one shared schema (date, market, campaign, spend, impressions, clicks, conversions) before any dashboard reads it.
- Check row counts, the latest date loaded and totals against each platform before a refresh, and flag missing days instead of filling them silently.

**What went wrong and how I fixed it.**

- A channel changed its export columns and broke a script. I added schema checks that fail loudly, so a change stops the run instead of producing wrong numbers.
- Totals didn't match between Australian and international markets because of time zones and currencies. I converted both at load, with the rules written down.
- Re-pulling a date range created duplicate rows. I de-duplicated on campaign, date and channel.

**Findings and results.** Weekly and monthly performance reporting for Australian and international markets, and the specific insights account teams needed for client conversations.&#32;

**What I'd do differently.** Turn the validation checks into automatic alerts, and document the pipelines earlier, since the role was short.

**Skills this shows.**

| Skill | How strong |
| --- | --- |
| Data pipelines and automation | I'm strong in this |
| Data validation and quality checks | I'm strong in this |
| R | I've worked with this |
| Marketing and campaign data | I've worked with this |
| SQL | I'm strong in this |

### User Liveness Detection · Truuth · ML Engineer intern · Jul to Oct 2023

**Context and my role.** A part-time ML engineering internship with Truuth, an identity verification and passwordless authentication company in Sydney. It was also my final-term thesis at Macquarie. I was in the AI/ML research team, in the User Liveness R&D stream, working with the company's data scientist.

**The problem.** Liveness detection decides whether the face in front of the camera is a real person. It has to catch three kinds of attack:

- **Photo or video attacks:** someone holds up a printed photo or a screen showing the user.
- **Deepfakes:** AI-generated video of the user moving or talking.
- **3D mask or model attacks:** a mask, or a model trained on the user's face.

Truuth's production liveness model was built on MobileNet. My task was to improve it using current research, so it caught more spoofs without rejecting real users.

**How it's measured.** Two error rates, both as close to 0 as possible:

- **False acceptance rate (FAR):** spoofs let through. This is the security failure.
- **False rejection rate (FRR):** real users turned away. This is the user-experience failure.

Lowering one usually raises the other, so every change was judged on both.

**What I did, in order:**

1. **Literature review** of current face anti-spoofing research.
2. **Shortlisted three papers with code** and summarised each on Confluence with its pros, cons and models: a generalizable semi-supervised method (Sergievskiy et al., 2022), Bi-FPNFAS using Fourier spectra (Roy et al., 2021) and PAtt-Lite, a lightweight MobileNet with patch attention (Ngwe et al., 2023). Two of them trained on the same datasets, OULU-NPU and Replay-Attack.
3. **Tried to reproduce the semi-supervised method**, the only one with public code, on AWS SageMaker. I prepared the MSU-MFSD dataset for it (below).
4. **Moved to a second paper:** a multi-scale colour inversion dual-stream CNN (Shu et al., 2023), which also uses a MobileNet backbone. I built its attention layer, PCBAM, on top of our MobileNet.
5. **Retrained on better data** for print attacks.
6. **Fused models** for print attacks, screen attacks and the base MobileNet into one prediction, and produced a TensorFlow Lite model for the app.

**Tools, and why I chose them.** Python, AWS S3 for the datasets, SageMaker notebook instances for training and experiments, PyTorch for the reproduced paper's code, MobileNet as the production backbone, and TensorFlow Lite for the model shipped to the mobile app. Confluence for the research write-ups, and Scrum for the team's way of working.

The production MobileNet was in TensorFlow/Keras, since the pretrained weights came as .h5 files and the output was TensorFlow Lite.

**Decisions and trade-offs.**

- **Start from research, but only papers with code.** Of the three shortlisted, only the semi-supervised method had a public implementation, so it was chosen first.
- **One dataset first.** Three datasets were available. I moved only MSU-MFSD into the environment at first, to get the setup working before scaling up.
- **Stop a paper when the cost outweighs the gain.** The reproduction needed most of the codebase rewritten, so the team agreed to drop it and try the next paper instead.
- **Don't ship a model that trades one failure for another.** The PCBAM version brought false rejections down to 0.04 but let 27% of spoofs through on production\_v2 data. We decided not to integrate it.
- **Fix the data before the architecture.** Once the base MobileNet was performing well, more and better training data looked more promising than further layers.
- **Combine specialists.** Separate models for print and screen attacks, fused with the base model, gave the best balance.

**What went wrong and how I fixed it.**

- **The paper's code wouldn't run.** Python and PyTorch versions didn't match the SageMaker instance (Amazon Linux 1). I had a new instance built on Amazon Linux 2 with Python 3.10.
- **Model format mismatch.** The code expected EfficientNet-B3 pretrained weights as a pickle file; the published weights were .h5. It was tightly coupled to its own training setup and dataset layout, which the paper didn't describe, and the repo's open issues on exactly these points were unanswered. I wrote my own main.py with custom values to get past the hard-wired run script. In the end it would have needed a near rewrite, so we stopped.
- **Dataset in the wrong shape.** MSU-MFSD arrived from S3 as split zip files of videos, sorted into real and attack. The code needed JPG frames split into train, test and validation sets. I wrote three notebooks to copy the data from S3, combine and unzip the archives, and convert the videos to images.
- **Rotating credentials.** The S3 bucket's keys changed regularly for security, so the copy script had to be updated every time it ran.
- **No code for the second paper.** The colour inversion method was described but not published, so I built PCBAM from the description. Adding colour inversion as an input to our model proved too complex, and the PCBAM results weren't good enough to keep going.
- **Real spoofs the model missed.** Spoof images in the production sample showed the frame of the phone or printed photo, and the model classed them as real. The training data was high-definition close-ups without that frame. We enlarged the crop to include the frame and split the images accordingly.
- **A bigger dataset made things worse.** I rebuilt the print-attack dataset (version 5 to version 6) and retrained, but version 6 performed worse, so the fusion used the version 5 model.

**Findings and results.** False acceptance and false rejection rates on test data:

| Model | FAR | FRR |
| --- | --- | --- |
| PCBAM on MobileNet, first test on production\_v2 data | 0.17 | 0.19 |
| PCBAM on MobileNet, retrained on balanced data, tested on production\_v2 | 0.27 | 0.04 |
| Print-attack model, print data | 0.14 | 0.14 |
| Fusion, majority vote | 0.10 | 0.08 |
| Fusion, weighted average | 0.03 | 0.20 |

The fused model was the best outcome. Weighted averaging caught almost every spoof but rejected more real users; majority voting balanced the two.

**Deployment.** I handed the lightweight TensorFlow Lite model to the app team to integrate. It went into the live, customer-facing identity verification app as scalable microservices on AWS SageMaker, improving detection accuracy and handling concurrent verification requests. Alongside that, I built and tuned the data processing pipelines on S3 and SageMaker for training and experiments, monitored the live services, supported feature deployments, and restored functionality within SLA timeframes when things broke.

**What I'd do differently.**

- Check that a paper's code runs and its data format is documented before committing weeks to it.
- Look at real production samples in the first week. The phone-frame problem only showed up late, and it explained more errors than any architecture change.
- Treat dataset versions like code, with a test before replacing the old one.

**Papers I worked from.**

- Sergievskiy, Vlasov and Trusov (2022), *Generalizable Method for Face Anti-Spoofing with Semi-Supervised Learning*.
- Roy et al. (2021), *Bi-FPNFAS: Bi-Directional Feature Pyramid Network for Pixel-Wise Face Anti-Spoofing by Leveraging Fourier Spectra*, Sensors.
- Ngwe et al. (2023), *PAtt-Lite: Lightweight Patch and Attention MobileNet for Challenging Facial Expression Recognition*.
- Shu et al. (2023), *Face spoofing detection based on multi-scale color inversion dual-stream convolutional neural network*, Expert Systems with Applications.

**Skills this shows.**

| Skill | How strong |
| --- | --- |
| Computer vision and CNNs | I'm strong in this |
| Reading and reproducing research papers | I'm strong in this |
| Dataset preparation (video to frames, splits) | I'm strong in this |
| Face anti-spoofing and liveness detection | I've worked with this |
| Attention modules (CBAM, PCBAM) | I've worked with this |
| Model fusion (weighted average, majority vote) | I've worked with this |
| Evaluating with FAR and FRR | I've worked with this |
| AWS SageMaker, S3 | I'm strong in this |
| PyTorch | I've worked with this |
| TensorFlow Lite | I've worked with it briefly |

### Medical Image Analysis Platform · Infinite Computer Solutions · Aug to Dec 2021

**Context and my role.** I worked at Infinite Computer Solutions, placed with their client GE HealthCare on its Edison Health Link platform: refining models that read MRI scans. It was a senior role. Besides the modelling, I trained new joiners and did their code reviews. I joined as a replacement for someone who had left, so I also had to understand his code and methods.

**The problem.** The model wasn't trained well enough to pick out anomalies, and there was no proper ETL structure. The data was all over the place, which made it hard to pinpoint and fix what was going wrong.

**Tools, and why I chose them.** Python and VS Code. The models were deployed behind Flask services, orchestrated through AWS SageMaker, and integrated with the platform in real time. CNN-based models for segmentation, classification and anomaly detection.

**Decisions and trade-offs.**

- Map the codebase before changing it. I went through it and designed a structure of the whole thing: which functions and files exist, which parameters connect them, and how they call each other. I turned that into an architecture document, so I could work on it and so juniors or anyone joining could follow it too.
- Build a proper ETL structure with the team before retraining, so training ran on clean, consistent data.
- Set up feedback loops so the models kept improving after release, in a regulated setting where compliance wasn't optional.
- Architecture for segmentation: U-Net&#32;

**What went wrong and how I fixed it.** Taking over someone else's code with no documentation and scattered data. Mapping the architecture first made the problems visible and gave the team a shared picture.

**Findings and results.** The models improved diagnostic accuracy by 25% and reduced false positives. *To add: how the 25% was measured, against what baseline.*

**What I'd do differently.** Write the architecture document as the first deliverable on any inherited codebase, not only when problems appear.

**Skills this shows.**

| Skill | How strong |
| --- | --- |
| Python | I'm strong in this |
| CNNs for medical imaging | I'm strong in this |
| ETL design | I'm strong in this |
| Code review and mentoring | I'm strong in this |
| Flask, AWS SageMaker | I've worked with this |

### Evacuation Risk Assessment · Tetra Soft · Dec 2020 to Jul 2021

**Context and my role.** I worked at Tetra Soft, placed with their client Chubb Insurance on its Passport 360 platform. The work was evaluating policies through predictive models of medical and political evacuation risk.

**The problem.** The insurer needed a consistent way to judge how likely a medical or political evacuation was for a destination or traveller, to support policy decisions, and the people using it weren't technical.

**Tools, and why I chose them.** Python and VS Code, Azure Data Factory and Databricks for data processing and workflow automation, Power BI to present the outputs to non-technical users, Scrum, and version control for the codebase. Git.

**Decisions and trade-offs.**

- Present results in Power BI, so the people deciding didn't have to read model output.
- Prefer models that can be explained to underwriters over the most accurate black box.

**What went wrong and how I fixed it.**

- Evacuations are rare, so the data was heavily imbalanced. Handled with class weighting and by judging models on recall for the rare class, not overall accuracy.
- Inputs came from several sources in different formats. The Data Factory and Databricks pipelines standardised them before modelling.

**Findings and results.** *To add.*

**What I'd do differently.** *To add.*

**Skills this shows.**

| Skill | How strong |
| --- | --- |
| Python | I'm strong in this |
| Power BI | I'm strong in this |
| Predictive modelling | I'm strong in this |
| Azure Data Factory | I've worked with this |
| Databricks | I've worked with this |
| Scrum, version control | I've worked with this |

### Sentiment Analysis with BERT · HCL · 2017 to 2020

**Context and my role.** At HCL I built a BERT-based sentiment analysis model and integrated it into a production voice platform. I also turned business requirements into technical specifications and managed the design and testing that followed.

**The problem.** The voice platform needed to tell how callers felt, positive, neutral or negative, at a scale nobody could listen to by hand.

**Tools, and why I chose them.** BERT and Python. Hugging Face Transformers, with the model fine-tuned on labelled call transcripts.

**Decisions and trade-offs.** BERT over keyword or bag-of-words methods, because it reads a word in the context of the whole sentence, which matters for negation ("not bad").

**What went wrong and how I fixed it.**

- It was an early lesson in the gap between a model that works in a notebook and one that works for users.
- Speech-to-text errors in the transcripts dragged accuracy down.
- BERT was slow for production, so latency had to be managed.

**Findings and results.** *To add.*

**What I'd do differently.** *To add.*

**Skills this shows.**

| Skill | How strong |
| --- | --- |
| NLP | I'm strong in this |
| BERT and transformers | I've worked with this |
| Python | I'm strong in this |
| Taking a model to production | I've worked with this |

### OCR Document Parsing · HCL · 2017 to 2020

**Context and my role.** I designed deep learning and OCR models in Python to parse documents automatically, replacing manual data entry. Microservices in ASP.NET and C# handled the requests.

**The problem.** Staff were typing data from documents into systems by hand, which was slow and error-prone.

**Tools, and why I chose them.** Python and VS Code for the models, ASP.NET and C# for the microservices. OCR engine: Tesseract

**Decisions and trade-offs.**

- Keep the models in Python and the service layer in .NET, matching the systems around it.
- Send fields with low recognition confidence to a person instead of entering them automatically.

**What went wrong and how I fixed it.**

- Poor scans and skewed pages. Cleaning up the image first (straightening, contrast) before OCR fixed most of them.
- Layouts varied between suppliers, so extraction rules written for one layout broke on the next.

**Findings and results.** *To add.*

**What I'd do differently.** *To add.*

**Skills this shows.**

| Skill | How strong |
| --- | --- |
| OCR and document parsing | I've worked with this |
| Deep learning | I'm strong in this |
| C#, ASP.NET | I've worked with this |
| Microservices | I've worked with this |

## How I work, and how I learn

This section is what the AI uses when a recruiter asks about a skill I haven't used much. Real examples make "fast learner" believable; the claim alone doesn't.

- **How I pick up a new tool:** I'm always keen to learn a new tool. In a field that moves this fast, you have to be a smart learner, not just a quick one. Three examples. At City of Gold Coast I picked up Power Automate on the job, and I now use it to automate pipelines and repetitive steps. I picked up AWS at earlier jobs, most recently machine learning on AWS at Truuth: writing notebooks, setting up environments, S3 buckets, the model registry. It took me one to two weeks to learn it, adapt and implement. Doing that on a live project made me learn faster, and it kept me motivated. Power Automate was a bit more complex, but it took about the same. Given good, validated source material, I can learn most things within two weeks. The most recent is Power BI, which I picked up as a Data Analyst at City of Gold Coast with no prior experience in it. I already understood data, statistics and how to get insights, but presenting them to clients is a different skill, so I had to learn visualization quickly. I've since delivered many successful solutions to clients with it. I keep an eye out for tools that make work faster.
- **Career moves that needed new skills:** Software engineering to ML. I started at HCL Technologies as a backend developer, testing and developing operating systems on Fujitsu servers. That's where I learned about clustering, virtualization and how servers interact. Then I moved into building software tools, which gave me my first hands-on work with models and with using streamlined data to get more insights. To make the move properly, I did a master's in data science at Macquarie University, so I'd understand data and the statistics behind it. I learned all of it through practice. I think that's the best way to learn: you see the work happen in front of you, and you can check each step to know whether you're on the right path or getting the wrong answers. *To add: ML to BI and Fabric.*
- **Building what didn't exist:** Most of my personal projects start because the data or the tool I wanted didn't exist yet. SEQ Transit AI: TransLink publishes monthly on-time averages but no stop-level or trip-level delay history, so I built my own collector on the real-time feed and started recording, because every day not collected is history I can't get back. That record is what the delay model learns from. The Automated Scheme Research Tool: government scheme details sit in long PDFs and web articles, so I built a tool that loads them and answers questions about benefits, eligibility, how to apply and which documents you need. Maternal Health and Early Outbreak Warning: after reading the UNCTAD 2021 white paper on AI for Good, I built a minimal prototype anyone could run locally, simple enough for one developer, an NGO or a researcher to pick up and extend. I've written up each of them on Medium.
- **How I work with business teams:** I collaborate well. Working at the council has taught me how to manage and maintain stakeholder requirements, and how to coordinate work across a team. Most of my work sits between the department asking the question and the data engineers, data scientists and business analysts who help deliver the answer, and the goal is a solution delivered on time. How I approach it: I start from the decision the person is trying to make, not the chart they ask for. I go through the requirements with them before I build, because a request is easy to misread, and I turn them into a short list of prioritised questions. I agree the deliverable up front and show a rough draft early, so sign-off comes from reacting to something real and the scope doesn't creep. I keep people updated as the work moves, and I'm open about what a dashboard can't answer when the data won't support it. Once it's built, I document the definitions and business rules so it still makes sense after I've moved on.
- **What I'm learning right now:** Prompting, and keeping up with AI models, chat assistants and agent tools as new versions come out. I read white papers, not just release notes. The UNCTAD 2021 paper on AI for Good is what started my Maternal Health project.

## Opinions

The AI only states a view that's written here. A few paragraphs each is enough. Skip any prompt I don't have a view on.

- **When generative AI is the wrong tool:** When the answer has to be exact and traceable. A council figure has to reconcile against the source system, and a generative model can give a confident answer that doesn't. In the Scheme Research Tool I used extractive question answering, which takes the answer straight from the source document, and kept the OpenAI API as an optional upgrade. Generative AI is good at drafting, summarising and searching messy text. For counts, totals and anything a decision will be checked against, I'd use a query, a rule or a simple model.
- **How I decide between a simple model and a complex one:** I start with the simplest model that could work and make the complex one earn its place. In the Maternal Health prototype I used logistic regression and rolling z-scores, because the people using it need to see why something was flagged. At Truuth the production model was MobileNet, small enough to run in the app, and the ensemble I built added print-attack and screen-attack models on top. I ask three questions: does the extra accuracy change the decision, can the people using it understand it, and can it run where it needs to run?
- **What makes a dashboard people actually use:** It answers the questions someone actually has to decide on. I turn requirements into a short, prioritised list of questions and answer the top ones well, rather than showing everything. People also have to trust the numbers, so I reconcile them against the source systems and write the definitions down. And it has to stay current without anyone chasing it, which is why I automate the refresh steps with Power Automate.
- **How I'd bring AI into a team that hasn't used it:** Start small, with one repetitive task people already find tedious, and show a working draft rather than a pitch. Keep a person reviewing the output until the team trusts it, and write down what the tool can't do, the way I documented limits, privacy and bias for the Maternal Health prototype. Then measure the time it saves and grow from there.
- **What I look for in a team or role:** A team that puts models into production, not just notebooks, because that's where I want to grow: from data analysis into ML engineering. I like working across data engineering, data science and the business, as I do now. And I want to keep learning on live projects, because that's how I learn fastest.
- **Something I changed my mind about:** I used to think the model was the hardest part of a data project. Building SEQ Transit AI and working at the council changed that. Often the data doesn't exist until you collect it, and a request is easy to misread, so most of the work is getting the right data and the right question. The model comes after that.

## Things the AI must not answer

For these, the AI says it's best discussed directly and gives my email: proteeksanyal1994@gmail.com.

- Salary, rates and expectations
- Notice period, start dates and availability
- Why I'm leaving or would leave a role
- Anything confidential about an employer, client or colleague
- Commitments on my behalf: interviews, offers, contracts
- *Add anything else:*
