import { useEffect, useRef, useState } from "react";
import { Camera, Upload, X } from "lucide-react";

interface Props {
  label: string;
  facingMode?: "user" | "environment";
  multiple?: boolean;
  accept?: string;
  onFileSelected?: (file: File) => void;
  onFilesSelected?: (files: File[]) => void;
}

export function CameraCapture({
  label,
  facingMode = "environment",
  multiple = false,
  accept = "image/jpeg,image/png,image/webp",
  onFileSelected,
  onFilesSelected,
}: Props) {
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopStream = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  useEffect(() => {
    return () => stopStream();
  }, []);

  const emitFiles = (list: File[]) => {
    if (onFilesSelected) onFilesSelected(list);
    else if (onFileSelected && list[0]) onFileSelected(list[0]);
  };

  const openCamera = async () => {
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode },
      });
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 50);
    } catch {
      setCameraError(
        "Camera access unavailable or denied. Please upload a file instead."
      );
    }
  };

  const capturePhoto = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (blob) {
          emitFiles([
            new File([blob], `capture_${Date.now()}.jpg`, {
              type: "image/jpeg",
            }),
          ]);
          stopStream();
          setCameraOpen(false);
        }
      },
      "image/jpeg",
      0.9
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-3">
        <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-600 text-white text-sm font-semibold cursor-pointer transition">
          <Upload className="w-4 h-4" />
          <span>Choose {label}</span>
          <input
            type="file"
            multiple={multiple}
            accept={accept}
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              if (files.length > 0) emitFiles(files);
              e.target.value = "";
            }}
          />
        </label>

        <button
          type="button"
          onClick={openCamera}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-navy-800 text-sm font-semibold transition"
        >
          <Camera className="w-4 h-4" />
          <span>Use Camera</span>
        </button>
      </div>

      {cameraError && (
        <p className="text-xs text-amber-600 dark:text-amber-400">
          {cameraError}
        </p>
      )}

      {cameraOpen && (
        <div className="p-4 rounded-xl border border-blue-200 dark:border-blue-800 bg-slate-950 space-y-3">
          <div className="flex items-center justify-between text-white text-xs">
            <span>Camera Preview ({label})</span>
            <button
              type="button"
              onClick={() => {
                stopStream();
                setCameraOpen(false);
              }}
              aria-label="Close camera"
              className="p-1 rounded hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="w-full max-h-72 rounded-lg object-contain bg-black"
          />
          <button
            type="button"
            onClick={capturePhoto}
            className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold"
          >
            Capture Photo
          </button>
        </div>
      )}
    </div>
  );
}
