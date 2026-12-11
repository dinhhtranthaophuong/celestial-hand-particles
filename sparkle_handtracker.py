"""Sparkle HandTracker — Pure Python 3D Particle Gesture Studio (Pygame + OpenCV + MediaPipe)."""

from __future__ import annotations

import math
import os
import sys
import threading
import time
import tkinter as tk
from tkinter import colorchooser
from dataclasses import dataclass, field
from typing import Optional, Tuple

import cv2
import mediapipe as mp
import numpy as np
import pygame

MAX_PARTICLES = 5000
DEFAULT_COUNT = 2600
STAR_COUNT = 500

MODE_ORDER = ["orb", "flow", "galaxy", "swirl", "blades"]
MODE_LABELS = {
    "orb": "Radiant Orb (Open Palm)",
    "flow": "Vortex Flow (1-2 Fingers)",
    "galaxy": "Galaxy Belt (Pinch)",
    "swirl": "Swirl Sphere (Fist)",
    "blades": "Celestial Blades & Halo (3 Fingers)",
}

BG_PRESETS = [
    ("Deep Black", "#030508"),
    ("Midnight Blue", "#071024"),
    ("Deep Purple", "#140724"),
    ("Dark Crimson", "#1a050b"),
    ("Dark Forest", "#04170f"),
]

THEME_PRESETS = [
    ("Emerald Gold", ("#4af588", "#ffd452", "#ff5e2b")),
    ("Cyber Neon", ("#00f5d4", "#9b5de5", "#f15bb5")),
    ("Fire Phoenix", ("#ffbe0b", "#fb5607", "#ff006e")),
    ("Frost Ice", ("#a8dadc", "#4cc9f0", "#4361ee")),
    ("Sakura", ("#ffccd5", "#ff758f", "#c9184a")),
]

HALO_PRESETS = [
    ("Gold & Emerald", ("#ffdf7a", "#72f59e")),
    ("Cyan & Violet", ("#00f5d4", "#9b5de5")),
    ("Solar Flare", ("#ffbe0b", "#ff006e")),
    ("Frost Ring", ("#a8dadc", "#4361ee")),
    ("Rose Halo", ("#ffccd5", "#ff4d6d")),
]


def hex_to_rgb(hex_str: str) -> np.ndarray:
    h = hex_str.lstrip("#")
    return np.array([int(h[i : i + 2], 16) for i in (0, 2, 4)], dtype=np.float32)


def hex_to_tuple(hex_str: str) -> Tuple[int, int, int]:
    h = hex_str.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


@dataclass
class AppState:
    lock: threading.Lock = field(default_factory=threading.Lock)
    running: bool = True
    mode: str = "orb"
    bg_hex: str = "#030508"
    theme_palette: Tuple[str, str, str] = ("#4af588", "#ffd452", "#ff5e2b")
    theme_dirty: bool = True
    halo_outer: str = "#ffdf7a"
    halo_inner: str = "#72f59e"
    glow: float = 0.95
    count: int = DEFAULT_COUNT
    count_dirty: bool = True
    spread: float = 1.0
    show_hud: bool = True

    # Hand / pointer tracking
    camera_active: bool = False
    hand_detected: bool = False
    hand_x: float = 0.0
    hand_y: float = 0.0
    camera_status: str = "Camera Off"
    latest_frame_ppm: Optional[bytes] = None


def dist3(a, b) -> float:
    return math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2)


def classify_gesture(landmarks) -> str:
    wrist = landmarks[0]
    middle_mcp = landmarks[9]
    palm_size = max(dist3(wrist, middle_mcp), 0.05)

    def is_extended(tip_idx: int, pip_idx: int) -> bool:
        return dist3(wrist, landmarks[tip_idx]) > dist3(wrist, landmarks[pip_idx]) * 1.12

    index_open = is_extended(8, 6)
    middle_open = is_extended(12, 10)
    ring_open = is_extended(16, 14)
    pinky_open = is_extended(20, 18)
    thumb_open = dist3(landmarks[4], landmarks[17]) > palm_size * 1.05

    pinch_dist = dist3(landmarks[4], landmarks[8])
    if pinch_dist < palm_size * 0.36 and (middle_open or ring_open or not index_open):
        return "galaxy"

    if thumb_open and index_open and not middle_open and not ring_open and pinky_open:
        return "blades"

    if not index_open and not middle_open and not ring_open and not pinky_open:
        return "swirl"

    if index_open and not ring_open and not pinky_open:
        return "flow"

    return "orb"


class CameraWorker:
    """Runs OpenCV webcam capture + MediaPipe HandLandmarker in a background thread."""

    def __init__(self, state: AppState):
        self.state = state
        self._stop_event = threading.Event()
        self._thread: Optional[threading.Thread] = None

    def start(self):
        if self._thread and self._thread.is_alive():
            return
        self._stop_event.clear()
        self._thread = threading.Thread(target=self._run, daemon=True)
        self._thread.start()

    def stop(self):
        self._stop_event.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=1.5)
        with self.state.lock:
            self.state.camera_active = False
            self.state.hand_detected = False
            self.state.latest_frame_ppm = None
            self.state.camera_status = "Camera Off"

    def _run(self):
        cap = cv2.VideoCapture(0, cv2.CAP_DSHOW if sys.platform == "win32" else cv2.CAP_ANY)
        if not cap.isOpened():
            cap = cv2.VideoCapture(0)
        if not cap.isOpened():
            with self.state.lock:
                self.state.camera_active = False
                self.state.camera_status = "No webcam found or in use"
            return

        cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
        cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)

        mp_hands = mp.solutions.hands
        mp_draw = mp.solutions.drawing_utils
        hands = mp_hands.Hands(
            max_num_hands=1,
            model_complexity=0,
            min_detection_confidence=0.55,
            min_tracking_confidence=0.55,
        )

        with self.state.lock:
            self.state.camera_active = True
            self.state.camera_status = "Camera Active"

        pending_mode = "orb"
        pending_count = 0
        smooth_x = 0.0
        smooth_y = 0.0

        try:
            while not self._stop_event.is_set() and self.state.running:
                ok, frame = cap.read()
                if not ok:
                    time.sleep(0.02)
                    continue

                frame = cv2.flip(frame, 1)
                rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                results = hands.process(rgb)

                detected = False
                if results.multi_hand_landmarks:
                    lm_obj = results.multi_hand_landmarks[0]
                    mp_draw.draw_landmarks(
                        frame,
                        lm_obj,
                        mp_hands.HAND_CONNECTIONS,
                        mp_draw.DrawingSpec(color=(102, 209, 255), thickness=2, circle_radius=3),
                        mp_draw.DrawingSpec(color=(158, 245, 114), thickness=2),
                    )
                    lm = lm_obj.landmark
                    cx = (lm[0].x + lm[9].x) * 0.5
                    cy = (lm[0].y + lm[9].y) * 0.5
                    target_x = (cx - 0.5) * 2.0
                    target_y = (0.5 - cy) * 2.0
                    smooth_x += (target_x - smooth_x) * 0.28
                    smooth_y += (target_y - smooth_y) * 0.28

                    raw_mode = classify_gesture(lm)
                    if raw_mode == pending_mode:
                        pending_count += 1
                    else:
                        pending_mode = raw_mode
                        pending_count = 1

                    detected = True

                preview = cv2.resize(frame, (320, 240))
                preview_rgb = cv2.cvtColor(preview, cv2.COLOR_BGR2RGB)
                ok_enc, buf = cv2.imencode(".ppm", preview_rgb)
                ppm_bytes = buf.tobytes() if ok_enc else None

                with self.state.lock:
                    self.state.hand_detected = detected
                    if detected:
                        self.state.hand_x = smooth_x
                        self.state.hand_y = smooth_y
                        if pending_count >= 3:
                            self.state.mode = pending_mode
                    if ppm_bytes is not None:
                        self.state.latest_frame_ppm = ppm_bytes
        finally:
            hands.close()
            cap.release()


class ParticleEngine:
    """Vectorized 3D particle simulation + OpenCV bloom renderer for Pygame."""

    def __init__(self):
        rng = np.random.default_rng(42)
        idx = np.arange(MAX_PARTICLES, dtype=np.float32)

        self.pos = rng.uniform(-3.0, 3.0, size=(MAX_PARTICLES, 3)).astype(np.float32)
        self.prev_pos = self.pos.copy()
        self.radial = np.power(rng.random(MAX_PARTICLES, dtype=np.float32), 0.65)
        self.theta = (np.pi * (1.0 + math.sqrt(5.0)) * idx).astype(np.float32)
        self.phi = np.arccos(1.0 - (2.0 * (idx + 0.5)) / DEFAULT_COUNT).astype(np.float32)
        self.speed = (0.6 + rng.random(MAX_PARTICLES, dtype=np.float32) * 1.4).astype(np.float32)
        self.phase = (rng.random(MAX_PARTICLES, dtype=np.float32) * (2.0 * np.pi)).astype(np.float32)

        self.blade_x = rng.uniform(-8.0, 8.0, size=MAX_PARTICLES).astype(np.float32)
        self.blade_y = rng.uniform(-6.5, 6.5, size=MAX_PARTICLES).astype(np.float32)
        self.blade_z = rng.uniform(-4.0, 2.0, size=MAX_PARTICLES).astype(np.float32)

        self.colors = np.zeros((MAX_PARTICLES, 3), dtype=np.uint8)

        # Background stars
        self.star_pos = np.column_stack(
            [
                rng.uniform(-18.0, 18.0, size=STAR_COUNT),
                rng.uniform(-12.0, 12.0, size=STAR_COUNT),
                rng.uniform(4.0, 20.0, size=STAR_COUNT),
            ]
        ).astype(np.float32)

        self.hand_world = np.zeros(3, dtype=np.float32)
        self.blade_mix = 0.0

    def update_palette(self, outer_hex: str, mid_hex: str, inner_hex: str):
        c_outer = hex_to_rgb(outer_hex)
        c_mid = hex_to_rgb(mid_hex)
        c_inner = hex_to_rgb(inner_hex)

        r = self.radial[:, None]
        col = np.empty((MAX_PARTICLES, 3), dtype=np.float32)
        mask = self.radial < 0.35
        t_low = np.clip(r[mask] / 0.35, 0.0, 1.0)
        t_high = np.clip((r[~mask] - 0.35) / 0.65, 0.0, 1.0)
        col[mask] = c_inner * (1.0 - t_low) + c_mid * t_low
        col[~mask] = c_mid * (1.0 - t_high) + c_outer * t_high
        self.colors = np.clip(col, 0, 255).astype(np.uint8)

    def update_count(self, count: int):
        idx = np.arange(count, dtype=np.float32)
        self.phi[:count] = np.arccos(1.0 - (2.0 * (idx + 0.5)) / count).astype(np.float32)

    def step(self, state: AppState, t: float, dt: float):
        safe_dt = min(dt, 0.05)
        with state.lock:
            mode = state.mode
            count = state.count
            spread = state.spread
            hx, hy = state.hand_x, state.hand_y
            if state.theme_dirty:
                self.update_palette(*state.theme_palette)
                state.theme_dirty = False
            if state.count_dirty:
                self.update_count(count)
                state.count_dirty = False

        target_hand = np.array([hx * 4.2, hy * 2.6, 0.0], dtype=np.float32)
        self.hand_world += (target_hand - self.hand_world) * 0.16

        self.blade_mix += ((1.0 if mode == "blades" else 0.0) - self.blade_mix) * 0.08
        self.prev_pos[:count] = self.pos[:count]

        phi = self.phi[:count]
        theta = self.theta[:count]
        rad = self.radial[:count]
        spd = self.speed[:count]
        ph = self.phase[:count]

        if mode == "orb":
            pulse = 1.0 + np.sin(t * 2.4 + rad * 4.0) * 0.08
            r = (1.1 + rad * 2.7) * pulse * spread
            ang = theta + t * 0.2
            tx = self.hand_world[0] + r * np.sin(phi) * np.cos(ang)
            ty = self.hand_world[1] + r * np.cos(phi)
            tz = r * np.sin(phi) * np.sin(ang)
            lerp_k = 0.12
        elif mode == "flow":
            ang = ph + t * spd * 1.4
            wave = np.sin(t * 1.7 + theta * 0.4) * 1.8 * spread
            sp = (1.8 + rad * 3.8) * spread
            tx = self.hand_world[0] + np.cos(ang) * sp + wave
            ty = self.hand_world[1] + np.sin(ang * 0.8 + phi) * (1.2 + rad * 2.2) * spread
            tz = np.sin(ang) * 2.5 * spread
            lerp_k = 0.06
        elif mode == "galaxy":
            ang = theta * 0.25 + t * (0.35 + (1.0 - rad) * 0.4)
            radius = (1.2 + rad * 5.8) * spread
            tx = self.hand_world[0] * 0.5 + np.cos(ang) * radius
            ty = self.hand_world[1] * 0.6 + np.sin(ang * 2.0 + t) * 0.45 + (rad - 0.5) * 0.6 * spread
            tz = np.sin(ang) * radius * 0.45
            lerp_k = 0.09
        elif mode == "swirl":
            spin = t * 1.8
            r = 2.35 * (0.35 + 0.65 * np.sin(phi)) * spread
            ang = theta + spin + phi * 2.5
            tx = self.hand_world[0] + r * np.sin(phi) * np.cos(ang)
            ty = self.hand_world[1] + r * np.cos(phi)
            tz = r * np.sin(phi) * np.sin(ang)
            lerp_k = 0.14
        else:  # blades
            self.blade_y[:count] += safe_dt * (3.2 + spd * 2.4)
            wrap = self.blade_y[:count] > 6.5
            if np.any(wrap):
                self.blade_y[:count][wrap] = -6.5
                self.blade_x[:count][wrap] = (
                    np.random.uniform(-8.0, 8.0, size=int(np.sum(wrap))).astype(np.float32)
                    + self.hand_world[0] * 0.25
                )
            tx = self.blade_x[:count] * spread
            ty = self.blade_y[:count]
            tz = self.blade_z[:count] * spread
            lerp_k = 0.22

        target = np.column_stack([tx, ty, tz])
        self.pos[:count] += (target - self.pos[:count]) * lerp_k

    def render(self, screen: pygame.Surface, state: AppState, t: float):
        w, h = screen.get_size()
        with state.lock:
            bg_rgb = hex_to_tuple(state.bg_hex)
            halo_outer = hex_to_tuple(state.halo_outer)
            halo_inner = hex_to_tuple(state.halo_inner)
            glow = state.glow
            count = state.count
            mode = state.mode

        # Render particles onto an offscreen canvas for clean bloom
        canvas = np.zeros((h, w, 3), dtype=np.uint8)
        canvas[:, :] = bg_rgb

        fov = min(w, h) * 0.85
        cam_z = 9.5

        # Draw background stars
        sz = self.star_pos[:, 2] + cam_z
        sx = (self.star_pos[:, 0] * fov / sz + w * 0.5).astype(np.int32)
        sy = (-self.star_pos[:, 1] * fov / sz + h * 0.5).astype(np.int32)
        smask = (sx >= 0) & (sx < w) & (sy >= 0) & (sy < h)
        canvas[sy[smask], sx[smask]] = np.clip(
            canvas[sy[smask], sx[smask]].astype(np.int16) + 90, 0, 255
        ).astype(np.uint8)

        # Project active particles
        p = self.pos[:count]
        z = p[:, 2] + cam_z
        valid = z > 1.2
        px = (p[valid, 0] * fov / z[valid] + w * 0.5).astype(np.int32)
        py = (-p[valid, 1] * fov / z[valid] + h * 0.5).astype(np.int32)
        cols = self.colors[:count][valid]

        if mode == "blades":
            # Vertical glowing sword/beam streaks
            streak_len = (16.0 + self.speed[:count][valid] * 10.0).astype(np.int32)
            x0 = px
            y0 = py + streak_len
            x1 = px
            y1 = py - streak_len
        else:
            # Directional velocity/radial streaks
            pp = self.prev_pos[:count]
            pz = np.maximum(pp[valid, 2] + cam_z, 1.2)
            ppx = (pp[valid, 0] * fov / pz + w * 0.5).astype(np.int32)
            ppy = (-pp[valid, 1] * fov / pz + h * 0.5).astype(np.int32)
            dx = px - ppx
            dy = py - ppy
            x0 = px - dx * 2
            y0 = py - dy * 2
            x1 = px + dx * 2
            y1 = py + dy * 2

        in_bounds = (px >= -30) & (px < w + 30) & (py >= -40) & (py < h + 40)
        indices = np.nonzero(in_bounds)[0]

        if mode == "blades":
            # Cap drawn swords at ~480 for crisp readability & 60fps
            max_swords = 480
            if len(indices) > max_swords:
                step = len(indices) // max_swords
                indices = indices[::step][:max_swords]

            scales = np.clip(9.0 / z[valid], 0.55, 1.85)
            for i in indices:
                cx = int(px[i])
                cy = int(py[i])
                sc = float(scales[i])
                c = (int(cols[i, 0]), int(cols[i, 1]), int(cols[i, 2]))
                core = (
                    min(255, c[0] + 110),
                    min(255, c[1] + 110),
                    min(255, c[2] + 90),
                )

                tip_y = int(cy - 26 * sc)
                shoulder_y = int(cy + 8 * sc)
                guard_y = int(cy + 10 * sc)
                pommel_y = int(cy + 20 * sc)
                blade_w = max(2, int(3.2 * sc))
                guard_w = max(5, int(9.5 * sc))

                # Pointed sword blade polygon
                blade_pts = np.array(
                    [
                        [cx, tip_y],
                        [cx + blade_w, int(cy - 14 * sc)],
                        [cx + blade_w, shoulder_y],
                        [cx - blade_w, shoulder_y],
                        [cx - blade_w, int(cy - 14 * sc)],
                    ],
                    dtype=np.int32,
                )
                cv2.fillConvexPoly(canvas, blade_pts, c, cv2.LINE_AA)
                # Bright inner ridge along the blade
                cv2.line(canvas, (cx, tip_y + 2), (cx, shoulder_y), core, max(1, int(1.4 * sc)), cv2.LINE_AA)
                # Cross-guard
                cv2.line(
                    canvas,
                    (cx - guard_w, guard_y),
                    (cx + guard_w, guard_y),
                    core,
                    max(2, int(2.6 * sc)),
                    cv2.LINE_AA,
                )
                # Hilt & glowing pommel
                cv2.line(canvas, (cx, guard_y), (cx, pommel_y), c, max(1, int(2.0 * sc)), cv2.LINE_AA)
                cv2.circle(canvas, (cx, pommel_y), max(2, int(2.2 * sc)), core, -1, cv2.LINE_AA)
        else:
            for i in indices:
                c = (int(cols[i, 0]), int(cols[i, 1]), int(cols[i, 2]))
                cv2.line(canvas, (int(x0[i]), int(y0[i])), (int(x1[i]), int(y1[i])), c, 2, cv2.LINE_AA)

        # Halo Ring in blades mode
        if self.blade_mix > 0.03:
            hx = int(w * 0.5 + self.hand_world[0] * 18)
            hy = int(h * 0.22)
            rx = int(min(w, h) * 0.24)
            ry = int(rx * 0.24)
            outer_c = tuple(int(v * self.blade_mix) for v in halo_outer)
            inner_c = tuple(int(v * self.blade_mix * 0.75) for v in halo_inner)
            angle_deg = math.sin(t * 0.7) * 8.0
            cv2.ellipse(canvas, (hx, hy), (rx, ry), angle_deg, 0, 360, outer_c, 3, cv2.LINE_AA)
            cv2.ellipse(
                canvas,
                (hx, hy),
                (int(rx * 0.82), int(ry * 0.82)),
                -angle_deg,
                0,
                360,
                inner_c,
                2,
                cv2.LINE_AA,
            )

        # Downsampled Bloom / Glow pass
        if glow > 0.02:
            small = cv2.resize(canvas, (max(1, w // 4), max(1, h // 4)), interpolation=cv2.INTER_LINEAR)
            blur = cv2.GaussianBlur(small, (0, 0), sigmaX=7.5, sigmaY=7.5)
            bloom = cv2.resize(blur, (w, h), interpolation=cv2.INTER_LINEAR)
            canvas = cv2.addWeighted(canvas, 1.0, bloom, float(glow * 0.9), 0)

        surf = pygame.surfarray.make_surface(np.transpose(canvas, (1, 0, 2)))
        screen.blit(surf, (0, 0))


def launch_controls_window(state: AppState, cam_worker: CameraWorker):
    """Runs the Controls + Camera Preview window in Tkinter."""
    root = tk.Tk()
    root.title("Sparkle Controls & Camera")
    root.geometry("390x820+1150+40")
    root.configure(bg="#0a0e16")
    root.resizable(True, True)

    fg = "#e8f5ee"
    muted = "#8aa396"
    card_bg = "#101724"
    accent = "#72f59e"

    def on_close():
        cam_worker.stop()
        with state.lock:
            state.running = False
        root.destroy()

    root.protocol("WM_DELETE_WINDOW", on_close)

    # Scrollable container
    canvas = tk.Canvas(root, bg="#0a0e16", highlightthickness=0)
    scrollbar = tk.Scrollbar(root, orient="vertical", command=canvas.yview)
    frame = tk.Frame(canvas, bg="#0a0e16")
    frame.bind("<Configure>", lambda e: canvas.configure(scrollregion=canvas.bbox("all")))
    canvas.create_window((0, 0), window=frame, anchor="nw", width=368)
    canvas.configure(yscrollcommand=scrollbar.set)
    canvas.pack(side="left", fill="both", expand=True)
    scrollbar.pack(side="right", fill="y")

    def make_card(title: str) -> tk.Frame:
        c = tk.Frame(frame, bg=card_bg, bd=1, relief="solid", padx=10, pady=8)
        c.pack(fill="x", padx=10, pady=6)
        tk.Label(c, text=title, bg=card_bg, fg=accent, font=("Segoe UI", 9, "bold")).pack(anchor="w")
        return c

    # 1. Camera section (same window!)
    cam_card = make_card("Webcam Hand Tracking")
    cam_top = tk.Frame(cam_card, bg=card_bg)
    cam_top.pack(fill="x", pady=(4, 6))
    cam_status_var = tk.StringVar(value="Camera Off")
    btn_cam = tk.Button(
        cam_top,
        text="Start Camera",
        bg="#163826",
        fg=accent,
        activebackground="#1f4d35",
        activeforeground=accent,
        relief="flat",
        font=("Segoe UI", 9, "bold"),
        padx=10,
        pady=4,
    )
    btn_cam.pack(side="left")
    tk.Label(cam_top, textvariable=cam_status_var, bg=card_bg, fg=muted, font=("Segoe UI", 8)).pack(
        side="right"
    )

    cam_preview = tk.Label(cam_card, bg="#000000", width=320, height=240, text="Camera Preview", fg=muted)
    cam_preview.pack()
    cam_preview.pack_forget()  # hidden until camera starts

    def toggle_camera():
        with state.lock:
            active = state.camera_active
        if not active:
            btn_cam.config(text="Stop Camera", bg="#3d191e", fg="#ff8787")
            cam_preview.pack(pady=(4, 2))
            cam_worker.start()
        else:
            cam_worker.stop()
            btn_cam.config(text="Start Camera", bg="#163826", fg=accent)
            cam_preview.pack_forget()

    btn_cam.config(command=toggle_camera)

    # 2. Effect Modes
    mode_card = make_card("Effect Mode (Keys 1-5)")
    mode_grid = tk.Frame(mode_card, bg=card_bg)
    mode_grid.pack(fill="x", pady=(4, 0))
    mode_buttons = {}
    short_names = {
        "orb": "1. Radiant Orb",
        "flow": "2. Vortex Flow",
        "galaxy": "3. Galaxy Belt",
        "swirl": "4. Swirl Sphere",
        "blades": "5. Celestial Blades",
    }

    def select_mode(m: str):
        with state.lock:
            state.mode = m

    for idx, m in enumerate(MODE_ORDER):
        b = tk.Button(
            mode_grid,
            text=short_names[m],
            command=lambda m=m: select_mode(m),
            bg="#182234",
            fg=fg,
            relief="flat",
            font=("Segoe UI", 8, "bold"),
            pady=5,
        )
        r, c_idx = divmod(idx, 2)
        if m == "blades":
            b.grid(row=r, column=0, columnspan=2, sticky="ew", padx=2, pady=2)
        else:
            b.grid(row=r, column=c_idx, sticky="ew", padx=2, pady=2)
        mode_buttons[m] = b
    mode_grid.columnconfigure(0, weight=1)
    mode_grid.columnconfigure(1, weight=1)

    # 3. Background Color
    bg_card = make_card("Background")
    bg_row = tk.Frame(bg_card, bg=card_bg)
    bg_row.pack(fill="x", pady=(4, 0))

    def set_bg(hx: str):
        with state.lock:
            state.bg_hex = hx

    for name, hx in BG_PRESETS:
        tk.Button(
            bg_row,
            bg=hx,
            width=3,
            height=1,
            relief="ridge",
            command=lambda h=hx: set_bg(h),
        ).pack(side="left", padx=3)

    def pick_bg():
        c = colorchooser.askcolor(title="Choose Background Color")[1]
        if c:
            set_bg(c)

    tk.Button(bg_row, text="+", width=3, bg="#1d283a", fg=fg, relief="flat", command=pick_bg).pack(
        side="left", padx=3
    )

    # 4. Light Streaks + Glow + Count + Spread
    light_card = make_card("Light Streaks")
    light_row = tk.Frame(light_card, bg=card_bg)
    light_row.pack(fill="x", pady=(4, 6))

    def set_theme(pal):
        with state.lock:
            state.theme_palette = pal
            state.theme_dirty = True

    for name, pal in THEME_PRESETS:
        tk.Button(
            light_row,
            bg=pal[0],
            width=3,
            height=1,
            relief="ridge",
            command=lambda p=pal: set_theme(p),
        ).pack(side="left", padx=3)

    def pick_light():
        c = colorchooser.askcolor(title="Choose Light Streaks Color")[1]
        if c:
            rgb = hex_to_rgb(c)
            mid = np.clip(rgb * 0.85 + 35, 0, 255).astype(int)
            inn = np.clip(rgb * 0.65 + 60, 0, 255).astype(int)
            pal = (c, f"#{mid[0]:02x}{mid[1]:02x}{mid[2]:02x}", f"#{inn[0]:02x}{inn[1]:02x}{inn[2]:02x}")
            set_theme(pal)

    tk.Button(light_row, text="+", width=3, bg="#1d283a", fg=fg, relief="flat", command=pick_light).pack(
        side="left", padx=3
    )

    glow_var = tk.DoubleVar(value=0.95)
    count_var = tk.IntVar(value=DEFAULT_COUNT)
    spread_var = tk.DoubleVar(value=1.0)

    def on_glow(v):
        with state.lock:
            state.glow = float(v)

    def on_count(v):
        with state.lock:
            state.count = int(float(v))
            state.count_dirty = True

    def on_spread(v):
        with state.lock:
            state.spread = float(v)

    for label_txt, var, frm, to, res, cmd in [
        ("Glow", glow_var, 0.0, 2.5, 0.05, on_glow),
        ("Count", count_var, 200, MAX_PARTICLES, 100, on_count),
        ("Spread", spread_var, 0.4, 2.2, 0.05, on_spread),
    ]:
        row = tk.Frame(light_card, bg=card_bg)
        row.pack(fill="x", pady=1)
        tk.Label(row, text=label_txt, width=7, anchor="w", bg=card_bg, fg=muted, font=("Segoe UI", 8)).pack(
            side="left"
        )
        tk.Scale(
            row,
            variable=var,
            from_=frm,
            to=to,
            resolution=res,
            orient="horizontal",
            showvalue=True,
            bg=card_bg,
            fg=accent,
            troughcolor="#1b2638",
            highlightthickness=0,
            command=cmd,
        ).pack(side="left", fill="x", expand=True)

    # 5. Halo Ring
    halo_card = make_card("Halo Ring")
    halo_row = tk.Frame(halo_card, bg=card_bg)
    halo_row.pack(fill="x", pady=(4, 0))

    def set_halo(outer_h: str, inner_h: str):
        with state.lock:
            state.halo_outer = outer_h
            state.halo_inner = inner_h

    for name, (oh, ih) in HALO_PRESETS:
        tk.Button(
            halo_row,
            bg=oh,
            width=3,
            height=1,
            relief="ridge",
            command=lambda o=oh, i=ih: set_halo(o, i),
        ).pack(side="left", padx=3)

    def pick_halo():
        c = colorchooser.askcolor(title="Choose Halo Ring Color")[1]
        if c:
            set_halo(c, c)

    tk.Button(halo_row, text="+", width=3, bg="#1d283a", fg=fg, relief="flat", command=pick_halo).pack(
        side="left", padx=3
    )

    # 6. Actions
    act_card = tk.Frame(frame, bg="#0a0e16")
    act_card.pack(fill="x", padx=10, pady=6)

    def toggle_hud():
        with state.lock:
            state.show_hud = not state.show_hud

    def reset_all():
        with state.lock:
            state.mode = "orb"
            state.bg_hex = "#030508"
            state.theme_palette = ("#4af588", "#ffd452", "#ff5e2b")
            state.theme_dirty = True
            state.halo_outer = "#ffdf7a"
            state.halo_inner = "#72f59e"
            state.glow = 0.95
            state.count = DEFAULT_COUNT
            state.count_dirty = True
            state.spread = 1.0
        glow_var.set(0.95)
        count_var.set(DEFAULT_COUNT)
        spread_var.set(1.0)

    tk.Button(act_card, text="Toggle HUD (H)", bg="#182234", fg=fg, relief="flat", command=toggle_hud).pack(
        side="left", fill="x", expand=True, padx=(0, 4)
    )
    tk.Button(act_card, text="Reset Defaults", bg="#182234", fg=fg, relief="flat", command=reset_all).pack(
        side="left", fill="x", expand=True, padx=(4, 0)
    )

    # Periodic UI refresh (sync mode highlight + camera preview)
    photo_ref = {"img": None}

    def poll():
        with state.lock:
            running = state.running
            cur_mode = state.mode
            cam_stat = state.camera_status
            ppm = state.latest_frame_ppm
            cam_on = state.camera_active

        if not running:
            root.destroy()
            return

        cam_status_var.set(cam_stat)
        for m, btn in mode_buttons.items():
            if m == cur_mode:
                btn.config(bg="#163826", fg=accent)
            else:
                btn.config(bg="#182234", fg=fg)

        if cam_on and ppm is not None:
            try:
                img = tk.PhotoImage(data=ppm)
                photo_ref["img"] = img
                cam_preview.config(image=img, text="")
            except tk.TclError:
                pass

        root.after(33, poll)

    root.after(33, poll)
    root.mainloop()


def main():
    os.environ.setdefault("SDL_VIDEO_WINDOW_POS", "40,40")
    pygame.init()
    screen = pygame.display.set_mode((1080, 780), pygame.RESIZABLE)
    pygame.display.set_caption("Sparkle HandTracker — 3D Particle Display")
    clock = pygame.time.Clock()
    font = pygame.font.SysFont("segoeui,consolas,arial", 15, bold=True)

    state = AppState()
    engine = ParticleEngine()
    cam_worker = CameraWorker(state)

    # Start Controls + Camera window on dedicated thread
    tk_thread = threading.Thread(target=launch_controls_window, args=(state, cam_worker), daemon=True)
    tk_thread.start()

    start_time = time.perf_counter()

    try:
        while True:
            with state.lock:
                if not state.running:
                    break

            dt = clock.tick(60) / 1000.0
            elapsed = time.perf_counter() - start_time

            for event in pygame.event.get():
                if event.type == pygame.QUIT:
                    with state.lock:
                        state.running = False
                elif event.type == pygame.KEYDOWN:
                    if event.key in (pygame.K_ESCAPE, pygame.K_q):
                        with state.lock:
                            state.running = False
                    elif event.key == pygame.K_h:
                        with state.lock:
                            state.show_hud = not state.show_hud
                    elif pygame.K_1 <= event.key <= pygame.K_5:
                        with state.lock:
                            state.mode = MODE_ORDER[event.key - pygame.K_1]
                elif event.type == pygame.MOUSEMOTION:
                    with state.lock:
                        if not state.hand_detected:
                            w, h = screen.get_size()
                            state.hand_x = (event.pos[0] / max(1, w)) * 2.0 - 1.0
                            state.hand_y = -((event.pos[1] / max(1, h)) * 2.0 - 1.0)

            engine.step(state, elapsed, dt)
            engine.render(screen, state, elapsed)

            # Bottom status pill
            with state.lock:
                show_hud = state.show_hud
                cur_mode = state.mode

            if show_hud:
                w, h = screen.get_size()
                label = f"✦  {MODE_LABELS[cur_mode]}"
                txt = font.render(label, True, (114, 245, 158))
                pad_x, pad_y = 16, 7
                pill_w = txt.get_width() + pad_x * 2
                pill_h = txt.get_height() + pad_y * 2
                pill_rect = pygame.Rect((w - pill_w) // 2, h - pill_h - 18, pill_w, pill_h)
                pill_surf = pygame.Surface((pill_w, pill_h), pygame.SRCALPHA)
                pygame.draw.rect(pill_surf, (14, 24, 18, 200), pill_surf.get_rect(), border_radius=999)
                pygame.draw.rect(pill_surf, (114, 245, 158, 120), pill_surf.get_rect(), width=1, border_radius=999)
                screen.blit(pill_surf, pill_rect.topleft)
                screen.blit(txt, (pill_rect.x + pad_x, pill_rect.y + pad_y))

            pygame.display.flip()
    finally:
        cam_worker.stop()
        with state.lock:
            state.running = False
        pygame.quit()


if __name__ == "__main__":
    main()
