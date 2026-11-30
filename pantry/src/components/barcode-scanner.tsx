import { useEffect, useRef, useState } from "react";
import { BrowserMultiFormatReader, NotFoundException } from "@zxing/library";
import { triggerHaptic } from "@/utils/scan-feedback";
import {
  buildConstraintAttempts,
  classifyCameraError,
  describeConstraints,
  findCameraIndex,
  isConstraintError,
  sortCameras,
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
        tried.push(describeConstraints(constraints));
        let timedOut = false;
        try {
          return await new Promise<MediaStream>((resolve, reject) => {
            const timer = setTimeout(() => {
              timedOut = true;
              reject(new Error("Camera initialization timed out (Driver freeze)"));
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
          if (!isConstraintError(err)) throw err;
        }
      }
      throw lastErr;
    };

    const initCamera = async () => {
      if (!isMounted) return;
      try {
        const stream = await openStream();

        if (!isMounted) {
          stream.getTracks().forEach(t => t.stop());
          return;
        }

        hasPermissionRef.current = true;
        currentIdRef.current = stream.getVideoTracks()[0]?.getSettings().deviceId ?? null;
        streamRef.current = stream;

        // Permission is now granted, so enumerateDevices() returns real ids and labels.
        if (availableCamerasRef.current.length === 0) {
          try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            const cams = sortCameras(devices.filter((d) => d.kind === "videoinput" && d.deviceId));
            availableCamerasRef.current = cams;
            if (isMounted) setAvailableCameras(cams);
          } catch {
            // Switching cameras is optional; scanning still works.
          }
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        setIsSwitching(false);

        const scanLoop = async () => {
          if (!isMounted || !videoRef.current) return;
          if (!pausedRef.current && videoRef.current.readyState === videoRef.current.HAVE_ENOUGH_DATA) {
            try {
              const result = await codeReaderRef.current?.decodeFromVideoElement(videoRef.current);
              if (result && !pausedRef.current) {
                setFlash(true);
                setTimeout(() => setFlash(false), 300);
                triggerHaptic(50);
                onScanRef.current(result.getText());
              }
            } catch (err) {
              if (!(err instanceof NotFoundException)) {
                // Ignore silent parsing errors on bad frames
              }
            }
          }
          setTimeout(scanLoop, 250); // Scan every 250ms (4 FPS) to save battery and avoid lockups
        };

        scanLoop();
      } catch (err: any) {
        setIsSwitching(false);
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

  const cycleCamera = async () => {
    const cams = availableCameras;
    if (cams.length <= 1 || isSwitching) return;
    setIsSwitching(true);

    stopStream();

    // CRITICAL: Wait 750ms for Android driver to safely release the hardware lens
    await new Promise((r) => setTimeout(r, 750));

    const current = findCameraIndex(cams, currentIdRef.current);
    targetIdRef.current = cams[(current + 1) % cams.length].deviceId;
    setOpenNonce((n) => n + 1);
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
      
      {flash && <div className="absolute inset-0 border-4 border-green-500 rounded-xl pointer-events-none opacity-100 z-10" />}
      {paused && <div className="absolute inset-0 bg-black/60 z-10 pointer-events-none backdrop-blur-sm" />}
    </div>
  );
}
