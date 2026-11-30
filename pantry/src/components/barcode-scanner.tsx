import { useEffect, useRef, useState } from "react";
import {
  BrowserMultiFormatReader,
  ChecksumException,
  FormatException,
  NotFoundException,
} from "@zxing/library";
import { triggerHaptic } from "@/utils/scan-feedback";
import {
  buildConstraintAttempts,
  classifyCameraError,
  describeConstraints,
  findCameraIndex,
  cameraTimeoutError,
  isRetryableOpenError,
  meanLuma,
  nextUntriedCamera,
  pickPreferredCamera,
  sortCameras,
  BLACK_FRAME_LUMA,
  type ScanError,
} from "@/utils/camera";
import { SwitchCamera } from "lucide-react";

export type { ScanError };

export interface BarcodeScannerProps {
  onScan: (barcode: string) => void;
  onError?: (error: ScanError) => void;
  paused?: boolean;
  active?: boolean;
}

export function BarcodeScanner({ 
  onScan, 
  onError, 
  paused = false, 
  active = true 
}: BarcodeScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const codeReaderRef = useRef<BrowserMultiFormatReader | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  
  const [flash, setFlash] = useState(false);
  const [availableCameras, setAvailableCameras] = useState<MediaDeviceInfo[]>([]);
  // Bumped to (re)open the camera; the device to open is held in targetIdRef.
  const [openNonce, setOpenNonce] = useState(0);
  const targetIdRef = useRef<string | null>(null);
  const currentIdRef = useRef<string | null>(null);
  const hasPermissionRef = useRef(false);
  const [isSwitching, setIsSwitching] = useState(false);
  // Cameras opened this session; used to walk past lenses that stream black frames.
  const triedIdsRef = useRef<Set<string>>(new Set());
  // Auto-advance past black lenses only until the user picks a lens themselves.
  const autoAdvanceRef = useRef(true);
  const [blackFeed, setBlackFeed] = useState(false);
  const [debugInfo, setDebugInfo] = useState("");
  // Shown until real frames arrive, so a hanging camera is visible to the user.
  const [status, setStatus] = useState<string | null>("Starting camera…");
  const debug = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("debug");

  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const availableCamerasRef = useRef<MediaDeviceInfo[]>([]);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  useEffect(() => {
    if (!active) return;
    let isMounted = true;
    
    if (!codeReaderRef.current) {
      codeReaderRef.current = new BrowserMultiFormatReader();
    }

    // Opens a stream, loosening constraints on Overconstrained/NotFound errors.
    // The first open may show a permission prompt, so it gets a longer timeout.
    const tried: string[] = [];
    const openStream = async (): Promise<MediaStream> => {
      const timeoutMs = hasPermissionRef.current ? 3000 : 30000;
      let lastErr: unknown;
      for (const constraints of buildConstraintAttempts(targetIdRef.current)) {
        const desc = describeConstraints(constraints);
        tried.push(desc);
        setDebugInfo(`opening ${desc} (timeout ${timeoutMs / 1000}s)`);
        let timedOut = false;
        try {
          return await new Promise<MediaStream>((resolve, reject) => {
            const timer = setTimeout(() => {
              timedOut = true;
              reject(cameraTimeoutError());
            }, timeoutMs);
            navigator.mediaDevices.getUserMedia(constraints).then(
              (s) => {
                clearTimeout(timer);
                // Stream arrived after we gave up: release the hardware.
                if (timedOut) s.getTracks().forEach((t) => t.stop());
                else resolve(s);
              },
              (e) => {
                clearTimeout(timer);
                reject(e);
              },
            );
          });
        } catch (err) {
          lastErr = err;
          // A hang (timeout) or constraint failure: try the next, looser request.
          if (!isRetryableOpenError(err)) throw err;
        }
      }
      throw lastErr;
    };

    const listCameras = async (): Promise<MediaDeviceInfo[]> => {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        // Before permission is granted, ids are empty strings; drop those.
        return sortCameras(devices.filter((d) => d.kind === "videoinput" && d.deviceId));
      } catch {
        return [];
      }
    };

    const rememberCameras = (cams: MediaDeviceInfo[]) => {
      availableCamerasRef.current = cams;
      if (isMounted) setAvailableCameras(cams);
    };

    const initCamera = async () => {
      if (!isMounted) return;
      setStatus(targetIdRef.current ? "Switching camera…" : "Starting camera…");
      try {
        // If permission was granted on an earlier visit, real ids are available
        // now: open the best rear lens by exact id straight away.
        if (!targetIdRef.current) {
          const cams = await listCameras();
          if (cams.length > 0) {
            hasPermissionRef.current = true;
            rememberCameras(cams);
            targetIdRef.current = pickPreferredCamera(cams);
          }
        }

        const stream = await openStream();

        if (!isMounted) {
          stream.getTracks().forEach(t => t.stop());
          return;
        }

        hasPermissionRef.current = true;
        currentIdRef.current = stream.getVideoTracks()[0]?.getSettings().deviceId ?? null;
        if (currentIdRef.current) triedIdsRef.current.add(currentIdRef.current);
        streamRef.current = stream;

        // Permission is now granted, so enumerateDevices() returns real ids and labels.
        if (availableCamerasRef.current.length === 0) {
          rememberCameras(await listCameras());
          // A first-time `video: true` grant may hand us the front or a secondary
          // lens: move to the preferred rear lens if it is a different camera.
          const preferred = pickPreferredCamera(availableCamerasRef.current);
          if (
            autoAdvanceRef.current &&
            preferred &&
            currentIdRef.current &&
            preferred !== currentIdRef.current &&
            !triedIdsRef.current.has(preferred)
          ) {
            void switchTo(preferred);
            return;
          }
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        setIsSwitching(false);
        setBlackFeed(false);

        // Some Android lenses (wide/macro/depth) open fine but only stream black
        // frames. Sample the feed; if it stays black, move on to the next lens.
        const checkFeed = (attempt: number) => {
          const v = videoRef.current;
          if (!isMounted || !v) return;
          let luma = 0;
          if (v.videoWidth > 0) {
            try {
              const canvas = document.createElement("canvas");
              canvas.width = 32;
              canvas.height = 32;
              const ctx = canvas.getContext("2d", { willReadFrequently: true });
              ctx?.drawImage(v, 0, 0, 32, 32);
              luma = ctx ? meanLuma(ctx.getImageData(0, 0, 32, 32).data) : 0;
            } catch {
              return; // Can't sample; don't guess.
            }
          }
          const label = stream.getVideoTracks()[0]?.label ?? "?";
          setDebugInfo(`${label} · ${v.videoWidth}x${v.videoHeight} · luma ${luma.toFixed(1)}`);
          if (luma >= BLACK_FRAME_LUMA) {
            setStatus(null);
            return;
          }
          // Give exposure a moment to settle before judging the lens.
          if (attempt < 2) {
            setTimeout(() => checkFeed(attempt + 1), 1500);
            return;
          }
          const next = autoAdvanceRef.current
            ? nextUntriedCamera(availableCamerasRef.current, triedIdsRef.current)
            : null;
          if (next) void switchTo(next);
          else {
            setStatus(null);
            setBlackFeed(true);
          }
        };
        setTimeout(() => checkFeed(1), 1500);

        // Decode one frame per tick with zxing's synchronous decode(). Do NOT use
        // decodeFromVideoElement(): it calls reset() (which clears the video's
        // srcObject) and then waits for a 'playing' event that never fires on an
        // already-playing video, so it both blanks the feed and never decodes.
        const scanLoop = () => {
          if (!isMounted || !videoRef.current) return;
          const v = videoRef.current;
          if (!pausedRef.current && v.readyState >= v.HAVE_CURRENT_DATA && v.videoWidth > 0) {
            try {
              const result = codeReaderRef.current?.decode(v);
              if (result && !pausedRef.current) {
                setFlash(true);
                setTimeout(() => setFlash(false), 300);
                triggerHaptic(50);
                onScanRef.current(result.getText());
              }
            } catch (err) {
              // NotFound / checksum / format errors just mean "no barcode in this frame".
              if (!(err instanceof NotFoundException || err instanceof ChecksumException || err instanceof FormatException)) {
                console.warn("Barcode decode failed", err);
              }
            }
          }
          setTimeout(scanLoop, 250); // 4 FPS to save battery and avoid lockups
        };

        scanLoop();
      } catch (err: any) {
        setIsSwitching(false);
        setStatus(null);
        const cb = onErrorRef.current;
        if (!cb) return;
        const scanErr = classifyCameraError(err);
        if (scanErr.type === "unknown" && tried.length > 0) {
          scanErr.message += ` · tried: ${tried.join(" → ")}`;
        }
        cb(scanErr);
      }
    };

    // Small delay before init to prevent concurrent access on fast mounts
    const timerId = setTimeout(initCamera, 200);

    return () => {
      isMounted = false;
      clearTimeout(timerId);
      stopStream();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, openNonce]);

  const switchTo = async (deviceId: string) => {
    setIsSwitching(true);
    stopStream();
    // CRITICAL: Wait 750ms for Android driver to safely release the hardware lens
    await new Promise((r) => setTimeout(r, 750));
    targetIdRef.current = deviceId;
    setOpenNonce((n) => n + 1);
  };

  const cycleCamera = async () => {
    const cams = availableCameras;
    if (cams.length <= 1 || isSwitching) return;
    autoAdvanceRef.current = false;
    const current = findCameraIndex(cams, currentIdRef.current);
    await switchTo(cams[(current + 1) % cams.length].deviceId);
  };

  if (!active) return null;

  return (
    <div className="relative w-full overflow-hidden bg-black min-h-[300px]">
      <video 
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className={`w-full h-full object-cover absolute inset-0 transition-opacity duration-300 ${isSwitching ? 'opacity-0' : 'opacity-100'}`}
      />
      
      {/* Target Box Overlay */}
      <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
         <div className="w-[250px] h-[150px] border-2 border-white/20 rounded-xl relative">
            <div className="absolute top-0 left-0 w-4 h-4 border-t-4 border-l-4 border-green-500 rounded-tl-lg" />
            <div className="absolute top-0 right-0 w-4 h-4 border-t-4 border-r-4 border-green-500 rounded-tr-lg" />
            <div className="absolute bottom-0 left-0 w-4 h-4 border-b-4 border-l-4 border-green-500 rounded-bl-lg" />
            <div className="absolute bottom-0 right-0 w-4 h-4 border-b-4 border-r-4 border-green-500 rounded-br-lg" />
         </div>
      </div>
      
      {availableCameras.length > 1 && (
        <button
          onClick={cycleCamera}
          disabled={isSwitching}
          className="absolute top-4 right-4 z-20 bg-black/60 text-white p-3 rounded-full backdrop-blur-sm border border-white/20 shadow-xl active:scale-95 transition-transform disabled:opacity-50"
        >
          <SwitchCamera className={`w-5 h-5 ${isSwitching ? 'animate-spin' : ''}`} />
        </button>
      )}
      
      {blackFeed && !isSwitching && (
        <div className="absolute inset-x-0 bottom-4 z-20 flex justify-center px-4 pointer-events-none">
          <p className="bg-black/70 text-white text-sm rounded-lg px-3 py-2 text-center max-w-[280px]">
            No image from this camera.
            {availableCameras.length > 1 ? " Tap the switch button to try another lens." : ""}
          </p>
        </div>
      )}

      {status && !blackFeed && (
        <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
          <p className="text-white/80 text-sm bg-black/50 rounded-lg px-3 py-1.5" role="status">
            {status}
          </p>
        </div>
      )}

      {debug && (
        <p className="absolute left-2 bottom-2 z-30 max-w-[90%] text-[10px] font-mono text-white/80 bg-black/60 rounded px-1.5 py-0.5 pointer-events-none break-all">
          {debugInfo || "init"} · cams {availableCameras.length} · build {__BUILD_ID__}
        </p>
      )}

      {flash && <div className="absolute inset-0 border-4 border-green-500 rounded-xl pointer-events-none opacity-100 z-10" />}
      {paused && <div className="absolute inset-0 bg-black/60 z-10 pointer-events-none backdrop-blur-sm" />}
    </div>
  );
}
