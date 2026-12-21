import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, Loader2, QrCode, StopCircle, Upload } from 'lucide-react';
import { authFetch, readJsonResponse } from '../lib/firebase.ts';
import type { LanguageCode } from '../lib/domain.ts';
import { ScanResultView, type ScanRecord, type ScanResultRecord } from './ScanResultView.tsx';

export function QrScannerView({
  language,
  activeWorkspaceId,
  onScanCompleted,
  onInspectUrl,
}: {
  language: LanguageCode;
  activeWorkspaceId: number | null;
  onScanCompleted: () => void;
  onInspectUrl: (url: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [decodedPayload, setDecodedPayload] = useState('');
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [latestScan, setLatestScan] = useState<{ scan: ScanRecord; result: ScanResultRecord } | null>(null);

  const stopCamera = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const analyzePayload = async (payload: string) => {
    if (!payload.trim()) return;
    setScanning(true);
    setError(null);
    try {
      const resp = await authFetch('/api/scans/qr', {
        method: 'POST',
        body: JSON.stringify({
          payload: payload.trim(),
          language,
          workspaceId: activeWorkspaceId,
        }),
      });
      const json = await readJsonResponse<any>(resp);
      if (!resp.ok) throw new Error(json.error || 'QR inspection failed.');
      setLatestScan(json);
      onScanCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to analyze QR destination.');
    } finally {
      setScanning(false);
    }
  };

  const scanVideoFrame = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !streamRef.current) return;

    if (video.readyState === video.HAVE_ENOUGH_DATA) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: 'dontInvert',
        });
        if (code?.data) {
          setDecodedPayload(code.data);
          stopCamera();
          void analyzePayload(code.data);
          return;
        }
      }
    }
    rafRef.current = requestAnimationFrame(scanVideoFrame);
  };

  const startCamera = async () => {
    setError(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Camera access is not available in this browser. You can upload a QR image instead.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      rafRef.current = requestAnimationFrame(scanVideoFrame);
    } catch {
      setError('Camera permission was denied or unavailable. Upload a QR screenshot instead.');
      stopCamera();
    }
  };

  const handleImageUpload = async (file: File | null) => {
    setError(null);
    if (!file) return;
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        setError('Could not read uploaded image.');
        return;
      }
      ctx.drawImage(bitmap, 0, 0);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: 'attemptBoth',
      });
      if (!code?.data) {
        setError('No readable QR code was found in that image. Try a sharper, cropped screenshot.');
        return;
      }
      setDecodedPayload(code.data);
      await analyzePayload(code.data);
    } catch {
      setError('Could not decode that image file.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="glass-surface rounded-xl p-6 space-y-5">
        <div className="flex items-start gap-3">
          <QrCode className="w-5 h-5 text-cyan-400 mt-0.5 shrink-0" />
          <div>
            <h2 className="text-lg font-semibold text-white">QR Code &amp; Payment Destination Scanner</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Decoded payloads are inspected safely before opening anything. Payment QR codes are checked for pre-filled amounts, unverified merchant codes, and refund lures.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label
            htmlFor="qr-upload"
            className="flex flex-col items-center justify-center p-6 rounded-xl border border-dashed border-slate-700 hover:border-cyan-400 bg-[#080f20] transition-colors cursor-pointer text-center space-y-2"
          >
            <Upload className="w-6 h-6 text-cyan-400" />
            <span className="text-sm font-medium text-white">Upload QR Image</span>
            <span className="text-xs text-slate-400">PNG, JPG, or screenshot</span>
            <input
              id="qr-upload"
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void handleImageUpload(e.target.files?.[0] || null)}
            />
          </label>

          {!cameraActive ? (
            <button
              type="button"
              onClick={() => void startCamera()}
              className="flex flex-col items-center justify-center p-6 rounded-xl border border-slate-700 hover:border-blue-400 bg-[#080f20] transition-colors cursor-pointer text-center space-y-2"
            >
              <Camera className="w-6 h-6 text-blue-400" />
              <span className="text-sm font-medium text-white">Scan with Camera</span>
              <span className="text-xs text-slate-400">Uses device camera locally</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={stopCamera}
              className="flex flex-col items-center justify-center p-6 rounded-xl border border-red-500/40 bg-red-950/25 transition-colors cursor-pointer text-center space-y-2"
            >
              <StopCircle className="w-6 h-6 text-red-400" />
              <span className="text-sm font-medium text-white">Stop Camera</span>
              <span className="text-xs text-red-300">Scanning live frames…</span>
            </button>
          )}
        </div>

        <div className={cameraActive ? 'block' : 'hidden'}>
          <div className="relative rounded-xl overflow-hidden border border-cyan-500/40 bg-black max-w-md mx-auto">
            <video ref={videoRef} playsInline muted className="w-full h-auto" />
            <canvas ref={canvasRef} className="hidden" />
          </div>
        </div>

        {/* Decoded destination preview (never auto-opened) */}
        <div className="space-y-2 pt-2 border-t border-slate-800/80">
          <label className="text-xs text-slate-400">Decoded Payload or Manual UPI / Link Entry</label>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={decodedPayload}
              onChange={(e) => setDecodedPayload(e.target.value)}
              placeholder="upi://pay?pa=merchant@bank&pn=Store&am=500 or https://..."
              className="flex-1 px-4 py-2.5 rounded-lg bg-[#080f20] border border-slate-700 focus:border-cyan-400 focus:outline-none text-sm text-white placeholder:text-slate-500 font-mono"
            />
            <button
              type="button"
              onClick={() => void analyzePayload(decodedPayload)}
              disabled={scanning || !decodedPayload.trim()}
              className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold transition-colors disabled:opacity-60 inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {scanning && <Loader2 className="w-4 h-4 animate-spin" />}
              {scanning ? 'Inspecting...' : 'Inspect Payload'}
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-950/40 border border-red-500/30 text-xs text-red-300">
            {error}
          </div>
        )}
      </div>

      {latestScan && (
        <ScanResultView
          scan={latestScan.scan}
          result={latestScan.result}
          onInspectUrl={onInspectUrl}
        />
      )}
    </div>
  );
}
