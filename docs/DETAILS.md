# AI Heart Disease Risk Predictor

A one-page questionnaire next to a beating 3D heart. Hover over the heart to look inside it and see your results from the risk models. No AI language model is used.

The project has two parts that run at the same time:

| Part | Folder | What it is | Address |
|---|---|---|---|
| Website | `frontend/` | React + Three.js (the page and the 3D heart) | http://localhost:5173 |
| Server | `backend/` | Python + FastAPI (risk models) | http://127.0.0.1:8010 |

You open the **website** in your browser. The website talks to the **server** behind the scenes.

---

## What you need installed (one time)

1. **VS Code**: https://code.visualstudio.com
2. **Node.js 20 or newer**: https://nodejs.org. Check it in a terminal with `node -v`.
3. **Python 3.10–3.13** (3.13 recommended): https://www.python.org/downloads. Anaconda or Homebrew Python also works.

Recommended VS Code extension: **Python** (by Microsoft). VS Code will offer it when you open the folder.

---

## Run it in VS Code

### 1. Open the folder
In VS Code: **File → Open Folder…**, choose **Desktop → AI Class Website**, and click **Open**. If VS Code asks whether you trust the authors, click **Yes**.

### 2. Install everything (first time only, about 2–3 minutes)
Open the menu **Terminal → Run Task…** and pick **1. Install everything**.

That task runs `setup.sh`. To run it yourself in **Terminal → New Terminal**, type:

```bash
bash setup.sh
```

The script:
- **Finds a suitable Python.** The plain `python3` on a Mac is often the old built-in 3.9, which is too old, so it looks for Python 3.10–3.13.
- **Sets up the server's Python.** It creates a fresh private environment in `backend/.venv` and installs the server's libraries into it.
- **Sets up the website.** It downloads the website's libraries into `frontend/node_modules`.

Run it again whenever you move or copy the project folder.

### 3. Start the app
**Terminal → Run Task… → 2. Start the app.** VS Code opens two terminal panels: one for the server, one for the website.

When the website panel shows `Local: http://localhost:5173/`, **Cmd-click** that link, or open http://localhost:5173 in your browser.

To do it by hand instead, open two terminals (**Terminal → New Terminal**, then the **+** button for the second one):

```bash
backend/.venv/bin/uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8010 --reload --reload-dir backend
```

```bash
cd frontend && npm run dev
```

### 4. Stop it
Click into each terminal panel and press **Ctrl + C**, or click the bin icon on the panel.

---

## Our team's model (neural network)

`aai595_model.ipynb` (a PyTorch network: 17 inputs → 6 → 1) runs inside the server. Its score shows up in the **Your results** panel as **"Our team's model"**, together with the answers that pushed the score up or down.

- `backend/ml/train_team_mlp.py` retrains it exactly as the notebook does: same data, seed 67, 70/15/15 split and 1000 epochs. It reproduces the notebook's numbers: test accuracy 0.819, ROC-AUC 0.886.
- The trained model is saved in `backend/ml/artifacts/team_mlp.json`. The server runs it without needing PyTorch.
- To retrain it (this needs PyTorch, a one-time download of about 100 MB):

```bash
backend/.venv/bin/pip install -r backend/requirements-train.txt
```

```bash
backend/.venv/bin/python -I backend/ml/train_team_mlp.py
```

It was trained on 920 patients who had already been referred for a heart test (UCI Heart Disease). Its score shows how closely someone's answers match the patients whose test found narrowed heart arteries. It is experimental and is not anyone's chance of having heart disease. Questions 9 and 11 (chest-pain type, resting ECG, treadmill heart rate) exist to feed this model. Any input left blank is filled in with a typical value from the training data, the same way the notebook does it.

---

## Calcium deposits on the heart

Question 11 can take a **coronary calcium score** from a CT calcium scan report: the total, and per artery if the report lists them. The heart then shows ivory deposits on the coronary arteries:

- **How many:** follows the score's band, from MedlinePlus: 1–9 minimal, 10–99 mild, 100–299 moderate, 300–999 severe, 1000+ extreme.
- **Where:** with per-artery scores, the deposits go on those arteries. With only a total, they are spread the way calcium is most often found (mostly the LAD, then the RCA, then the LCx). The exact spots are illustrative.
- **No score:** no calcium is drawn, because only a CT scan can measure it. The results panel offers a clearly labelled example instead.

---

## Common problems

| You see | Fix |
|---|---|
| `Port 5173 is already in use` | Another copy of the website is still running. Close the other terminal, or run `lsof -ti:5173 \| xargs kill`. |
| `Address already in use` (port 8010) | Same for the server: `lsof -ti:8010 \| xargs kill`. |
| Page shows "Analysis service offline" | The server isn't running. Start it (step 3). |
| `command not found: npm` / `node` | Install Node.js, then restart VS Code. |
| `bad interpreter` or `No such file` for `.venv` | The Python environment is from the old location. Run task **1. Install everything** again. |
| `No matching distribution found for fastapi==…` | Your `python3` is too old (3.9). Use `bash setup.sh`, which picks a newer Python, or install Python 3.13. |
| Page loads but `127.0.0.1:5173` doesn't | Use `http://localhost:5173` instead. |

---

## What's inside

```
AI Class Website/
├── frontend/     website: questionnaire, 3D heart, ECG, results panel
├── backend/      server: PREVENT equations, team neural network, calcium score, experimental model
├── assets/       images and textures used by the website
├── shared/       anatomy text used by both parts
└── CONTRACT.md   technical notes on how the parts talk to each other
```

Run the backend tests with:

```bash
backend/.venv/bin/python -m pytest backend/tests -q
```

*For education and risk awareness. Not a medical diagnosis.*
