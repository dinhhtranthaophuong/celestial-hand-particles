# Sparkle HandTracker

Real-time 3D particle gesture studio controlled by webcam hand tracking (MediaPipe HandLandmarker + Three.js + GLSL + UnrealBloomPass). No Node.js or third-party Python packages required.

## Quick Start

1. **Clone the repository:**
   ```bash
   git clone <your-repo-url>
   cd "sparkle handtracker"
   ```

2. **Run the app:**
   - **VS Code:** Open the folder and press **`F5`** (or open `run_app.py` and click **Run**).
   - **Terminal:**
     ```bash
     python run_app.py
     ```
   It will automatically open a standalone desktop window (`127.0.0.1` local origin so webcam & ES modules work out of the box) and exit cleanly when you close the window.

## Controls

- **Webcam Mode:** Click **Start Camera** and allow webcam access:
  1. **Open Palm (5 fingers):** Radiant Orb
  2. **1–2 Fingers:** Vortex Flow
  3. **Pinch (Thumb + Index):** Galaxy Belt
  4. **Fist:** Swirl Sphere
  5. **3 Fingers (Thumb + Index + Pinky):** Celestial Blades & Halo
- **Mouse & Keyboard Fallback:** Move the mouse to guide particles, press keys **`1`–`5`** to switch modes, and press **`H`** to toggle the HUD.
- **Customization:** Adjust **Background**, **Light Streaks**, **Glow**, and **Halo Ring** colors live from the top-left panel.

## Requirements

- **Python 3.8+** (standard library only)
- **Chrome, Edge, or Chromium** (falls back to default browser if not found)
- Internet connection on first load to fetch Three.js and MediaPipe WASM/model from CDN
