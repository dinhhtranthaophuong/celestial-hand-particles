# Sparkle HandTracker

Pure Python Desktop 3D Particle Gesture Studio (Pygame + OpenCV + MediaPipe). No web browser, no Node.js, and no local server required.

## 1. Installation

```powershell
python -m pip install -r requirements.txt
```

## 2. Run

* **VS Code:** Open `sparkle_handtracker.py` and click **Run** (or press **`F5`**).
* **Terminal:**
  ```powershell
  python sparkle_handtracker.py
  ```

Running the script opens two desktop windows side by side:
1. **3D Particle Display:** Clean full-viewport 3D particle canvas with OpenCV Gaussian bloom and status pill.
2. **Controls & Camera Window:** Contains **Start/Stop Camera** + live webcam hand-skeleton preview, **Effect Mode (1–5)**, **Background**, **Light Streaks** (colors, **Glow**, **Count**, **Spread**), and **Halo Ring** color controls.

## 3. Controls

* **Webcam Hand Gestures:**
  1. **Open Palm (5 fingers):** Radiant Orb
  2. **1–2 Fingers:** Vortex Flow
  3. **Pinch (Thumb + Index):** Galaxy Belt
  4. **Fist:** Swirl Sphere
  5. **3 Fingers (Thumb + Index + Pinky):** Celestial Blades & Halo
* **Keyboard & Mouse:** Move mouse to guide particles when camera is off; press **`1`–`5`** to switch modes, **`H`** to toggle the status pill, and **`Esc`** or **`Q`** to quit.
