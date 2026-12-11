# Sparkle HandTracker

Real-time 3D particle gesture studio controlled by webcam hand tracking (Three.js + GLSL + UnrealBloomPass + MediaPipe HandLandmarker). No Node.js or third-party Python packages required.

## Quick Start

1. **Clone the repository:**
   ```bash
   git clone <your-repo-url>
   cd "sparkle handtracker"
   ```

2. **Run the app:**
   - **VS Code:** Open `run_app.py` and click **Run** (or press **`F5`**).
   - **Terminal:**
     ```bash
     python run_app.py
     ```
   It automatically launches two standalone desktop windows side by side:
   - **3D Particle Display** (`index.html`)
   - **Controls & Camera** (`controls.html`) — includes **Start/Stop Camera**, live hand-skeleton preview, **Effect Mode (1–5)**, **Background**, and **Light Streaks** (colors, **Glow**, **Count**, **Spread**, **Speed**).

## Controls

* **Webcam Hand Gestures:**
  1. **Open Palm (5 fingers):** Radiant Orb
  2. **1–2 Fingers:** Vortex Flow
  3. **Pinch (Thumb + Index):** Galaxy Belt
  4. **Fist:** Swirl Sphere
  5. **3 Fingers (Thumb + Index + Pinky):** Celestial Blades
* **Keyboard & Mouse:** Move mouse to guide particles when camera is off; press **`1`–`5`** to switch modes and **`H`** to toggle the HUD.
