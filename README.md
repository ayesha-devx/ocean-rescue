# 🌊 OceanRescue
### AI-Driven Geospatial Intelligence for Marine Debris Detection, Drift Forecasting & Recovery Optimization

<p align="center">
  <strong>Every Net Found. Every Life Saved.</strong>
</p>

<p align="center">
  AI-Powered Marine Intelligence | Computer Vision | Geospatial Analytics | Oceanographic Data
</p>

---

## 🌍 About OceanRescue

OceanRescue is an AI-powered marine intelligence platform designed to detect, monitor, analyze, and support the recovery of marine debris, particularly **Abandoned, Lost, and Discarded Fishing Gear (ALDFG)**, commonly known as ghost gear.

Lost fishing nets, ropes, and other fishing equipment pose serious threats to marine ecosystems, underwater biodiversity, and ocean health. Locating this debris and understanding its potential movement is a significant challenge for marine conservation and recovery organizations.

OceanRescue integrates artificial intelligence, computer vision, oceanographic datasets, bathymetric information, and geospatial intelligence to support a more informed and data-driven approach to marine debris monitoring and recovery.

The platform combines an AI-powered detection pipeline with environmental data processing and an interactive web-based monitoring interface.

## 🎯 Problem Statement

Marine debris and abandoned fishing gear create long-term environmental hazards. Existing monitoring and recovery processes face several challenges:

- Difficulty detecting and identifying underwater marine debris.
- Limited visibility into the geographical distribution of lost fishing gear.
- Challenges in understanding ocean currents and environmental conditions affecting debris movement.
- Lack of integrated marine, oceanographic, and bathymetric information.
- Difficulties in planning efficient and informed recovery operations.

OceanRescue addresses these challenges through an integrated marine intelligence system that connects detection, environmental analysis, geospatial visualization, and recovery planning.

## 🚀 Core Features

### 1. AI-Powered Underwater Debris Detection
- YOLO-based computer vision inference.
- Underwater marine debris identification.
- Integration of underwater image datasets.
- Support for object detection and instance segmentation workflows.

### 2. Ocean Drift Forecasting
- Ocean current data integration.
- Wind and wave dataset processing.
- Environmental condition analysis.
- Data-driven drift forecasting workflows to understand potential debris movement.

### 3. Geospatial Intelligence
- Geographical analysis of marine incidents.
- Spatial visualization of marine-related information.
- Integration of sensitive marine area datasets.
- Geospatial context for monitoring and recovery operations.

### 4. Bathymetry & Underwater Analysis
- Integration of bathymetric datasets.
- Underwater depth information.
- Seabed-related environmental context.
- Support for understanding underwater conditions.

### 5. Marine Recovery Planning
- Identification of potential debris locations.
- Integration of detection and environmental information.
- Geospatial context for recovery decisions.
- Support for informed marine conservation operations.

### 6. Interactive Web Dashboard
- React-based marine intelligence interface.
- Centralized monitoring environment.
- Marine incident visualization.
- Integration with backend API services.

## 🧠 Technology Stack

| Domain | Technologies |
|---|---|
| Frontend | React.js, JavaScript, HTML, CSS |
| Frontend Build Tool | Vite |
| Backend | Python, FastAPI |
| Computer Vision | YOLO, OpenCV |
| AI / ML | Deep Learning, Computer Vision |
| Data Processing | Python, NumPy, Pandas |
| Oceanographic Data | Copernicus Marine Data, Ocean Currents |
| Environmental Data | Wind and Wave Datasets |
| Underwater Data | Bathymetry and Sonar Datasets |
| Version Control | Git and GitHub |

## 🏗️ System Architecture

OceanRescue follows a modular architecture that connects multiple data sources with AI inference, environmental processing, backend services, and the frontend dashboard.

```mermaid
flowchart TD
    A[Marine and Environmental Datasets]

    A --> B[Dataset Integration and Processing]

    B --> C[AI-Based Debris Detection]
    B --> D[Oceanographic Data Processing]
    B --> E[Bathymetry and Geospatial Analysis]

    C --> F[Marine Debris Identification]
    D --> G[Ocean Drift Analysis]
    E --> H[Spatial and Underwater Intelligence]

    F --> I[FastAPI Backend]
    G --> I
    H --> I

    I --> J[React Web Application]

    J --> K[Marine Monitoring Dashboard]
    J --> L[Incident Visualization]
    J --> M[Recovery Planning]
```

## 📂 Repository Structure

```text
ocean-rescue/
│
├── backend/
│   └── FastAPI backend and AI inference services
│
├── frontend/
│   └── React and Vite web application
│
├── models/
│   └── AI model weights
│
├── dataset/
│   └── Underwater trash instance segmentation dataset
│
├── dataset_integration/
│   └── Dataset integration and preprocessing pipelines
│
├── sea clear dataset/
│   └── SeaClear Marine Debris Dataset
│
├── fishing_gear_incidents/
│   └── Fishing gear incident data
│
├── sensitive_marine_areas/
│   └── Marine conservation area datasets
│
├── bathymetry dataset/
│   └── Bathymetric data
│
├── ocean currents dataset/
│   └── Ocean current data
│
├── wave dataset/
│   └── Wave data
│
├── wind dataset/
│   └── Wind data
│
├── new wind dataset/
│   └── Additional wind data
│
├── copernicus_hourly_test/
├── copernicus_offshore_test/
├── copernicus_offshore_test_2/
│   └── Copernicus data experiments and testing
│
├── ngo_backend/
│   └── NGO-related backend services
│
├── docs/
│   └── Project documentation
│
├── stitch_oceanrescue_conservation_operations_platform/
├── stitch_oceanrescue_landing page/
├── stitch_oceanrescue_marine_intelligence_dashboard/
│   └── UI design resources
│
├── OceanRescue_Project_Master_Document.pdf
├── README.md
├── README.txt
├── .env.example
└── LICENSE.txt
```

## 📊 Datasets & Data Integration

OceanRescue incorporates multiple marine and environmental datasets to support its detection and intelligence workflows.

| Dataset | Application |
|---|---|
| TrashCAN Dataset | Underwater trash detection and instance segmentation |
| SeaClear Marine Debris Dataset | Marine debris identification |
| Fishing Gear Incidents | Fishing gear incident information |
| Ocean Currents Dataset | Ocean movement analysis |
| Wind Dataset | Wind-related environmental information |
| Wave Dataset | Wave and ocean condition analysis |
| Bathymetry Dataset | Underwater depth and seabed information |
| Sensitive Marine Areas | Marine conservation and spatial analysis |
| Copernicus Datasets | Oceanographic data integration and testing |

The repository also includes dataset integration pipelines, environmental data processing scripts, and Copernicus-related experiments.

## ⚙️ Installation & Setup

### Prerequisites

Make sure the following are installed:

- Python 3.9 or higher
- Node.js 18 or higher
- npm
- Git

### Step 1: Clone the Repository

```bash
git clone https://github.com/ayesha-devx/ocean-rescue.git

cd ocean-rescue
```

### Step 2: Set Up the Backend

Create a Python virtual environment:

```bash
python -m venv venv
```

Activate the environment.

**Windows:**

```bash
venv\Scripts\activate
```

**Linux / macOS:**

```bash
source venv/bin/activate
```

Install backend dependencies:

```bash
pip install -r backend/requirements.txt
```

Start the backend server:

```bash
python -m uvicorn backend.app.main:app --reload --port 8000
```

The backend will run at:

`http://localhost:8000`

Access interactive API documentation at:

`http://localhost:8000/docs`

### Step 3: Set Up the Frontend

Open another terminal and navigate to the frontend directory:

```bash
cd frontend
```

Install dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

Access the frontend at:

`http://localhost:5173`

### Step 4: Environment Configuration

If your local setup requires environment variables, refer to the `.env.example` file in the repository and configure the required values before starting the application.

## 🔬 Research & Technical Approach

OceanRescue brings together several technical domains:

**Computer Vision**
- Underwater image analysis.
- YOLO-based object detection.
- Marine debris identification.

**Oceanographic Intelligence**
- Ocean current data integration.
- Wind and wave information processing.
- Environmental data analysis.

**Geospatial Analysis**
- Marine incident mapping.
- Spatial data integration.
- Sensitive marine area analysis.

**Underwater Intelligence**
- Bathymetric data integration.
- Underwater depth analysis.
- Seabed-related environmental context.

**Application Development**
- FastAPI-based backend services.
- React-based frontend application.
- Modular data and inference pipelines.

## 🔮 Future Scope

OceanRescue can be further enhanced through:

- Improved underwater detection and classification models.
- More advanced ocean drift prediction algorithms.
- Real-time oceanographic data integration.
- Satellite imagery and remotely operated vehicle (ROV) data integration.
- Intelligent recovery route optimization.
- NGO collaboration and recovery coordination.
- Automated marine incident reporting.
- Advanced marine conservation analytics.

## 🌱 Environmental Impact

OceanRescue aims to support marine conservation by:

- Improving the identification of underwater marine debris.
- Supporting monitoring of abandoned and lost fishing gear.
- Promoting data-driven recovery decisions.
- Helping conservation organizations understand marine environmental conditions.
- Contributing towards healthier marine ecosystems and safer underwater environments.

## 👩‍💻 Author

**Ayesha Topiwala**

Computer Engineering Student | Full Stack Development | AI & Machine Learning

GitHub: [@ayesha-devx](https://github.com/ayesha-devx)

Project Repository: [OceanRescue](https://github.com/ayesha-devx/ocean-rescue)

## 📄 License

This project is distributed under the license specified in the repository's `LICENSE.txt` file.

---

<p align="center">
  🌊 <strong>OceanRescue — Every Net Found. Every Life Saved.</strong>
</p>

<p align="center">
  Technology for cleaner oceans and a sustainable marine future.
</p>
