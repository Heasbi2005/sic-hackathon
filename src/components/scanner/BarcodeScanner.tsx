import { beginNewScannedProduct } from '../../utils/barcodeWorkflow';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats, CameraDevice } from 'html5-qrcode';
import {
  Camera,
  X,
  AlertCircle,
  Keyboard,
  CheckCircle2,
  Volume2,
  VolumeX,
  RefreshCw,
  Zap,
  Sparkles,
  Package,
  Calendar,
  Layers,
  ArrowRight,
  PlusCircle,
  Link as LinkIcon,
  HelpCircle,
  SlidersHorizontal,
} from 'lucide-react';
import { parseBarcode, ParsedBarcodeResult } from '../../utils/barcodeParser';
import { useInventory } from '../../context/InventoryContext';
import { Product } from '../../types/inventory';
import { useRouter } from '../../router/Router';

function cameraLabel(label: string, index: number) {
  if (/\b(back|rear|environment)\b|خلفية/i.test(label)) return `كاميرا خلفية — ${label}`;
  if (/\b(front|user|selfie)\b|أمامية/i.test(label)) return `كاميرا أمامية — ${label}`;
  if (/\b(external|usb)\b|خارجية/i.test(label)) return `كاميرا خارجية — ${label}`;
  if (/\b(integrated|built[ -]?in|internal)\b|مدمجة/i.test(label)) return `كاميرا مدمجة — ${label}`;
  return label || `كاميرا ${index + 1}`;
}

export interface ScanPayload {
  barcode: string;
  parsed: ParsedBarcodeResult;
  product?: Product;
}

interface BarcodeScannerProps {
  isOpen: boolean;
  onClose: () => void;
  onScanSuccess: (barcode: string) => void;
  onScanPayload?: (payload: ScanPayload) => void;
  title?: string;
  subtitle?: string;
  defaultContinuous?: boolean;
  unknownAction?: 'create' | 'callback';
}

export const BarcodeScanner: React.FC<BarcodeScannerProps> = ({
  isOpen,
  onClose,
  onScanSuccess,
  onScanPayload,
  title = 'قارئ الباركود والـ QR الذكي',
  subtitle = 'يدعم كود المنتجات المصرية EAN-13، والـ GS1 QR، وتواريخ الصلاحية والتشغيلات',
  defaultContinuous = false,
  unknownAction = 'create',
}) => {
  const { lookupBarcode, products } = useInventory();
  const { navigate } = useRouter();

  const [cameras, setCameras] = useState<CameraDevice[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [manualCode, setManualCode] = useState<string>('');
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [isContinuous, setIsContinuous] = useState<boolean>(defaultContinuous);
  const [isLookingUp, setIsLookingUp] = useState<boolean>(false);

  // Result card state
  const [scannedResult, setScannedResult] = useState<{
    rawCode: string;
    parsed: ParsedBarcodeResult;
    matchedProduct?: Product;
  } | null>(null);

  const cameraOperationRef = useRef<Promise<void>>(Promise.resolve());
  const preferredCameraRef = useRef('');
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const containerId = 'interactive-barcode-reader';
  const lastScannedTimeRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });

  // Sound synthesizer for crisp POS beep
  const playBeep = useCallback((isSuccess = true) => {
    if (isMuted) return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const audioCtx = new AudioCtx();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();

      osc.type = isSuccess ? 'sine' : 'sawtooth';
      osc.frequency.setValueAtTime(isSuccess ? 880 : 330, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.18, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.14);

      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.14);

      // Haptic feedback if available on mobile
      if ('vibrate' in navigator) {
        navigator.vibrate(isSuccess ? 60 : [50, 50, 50]);
      }
    } catch {
      // AudioContext policy or unsupported
    }
  }, [isMuted]);

  const queueCameraOperation = (operation: () => Promise<void>) => {
    const next = cameraOperationRef.current.then(operation);
    cameraOperationRef.current = next.catch(error => {
      console.warn('Camera operation failed:', error);
    });
    return next;
  };

  // Enumerate without opening another stream while the selected camera is running.
  const refreshCameras = async () => {
    try {
      const devices = (await navigator.mediaDevices.enumerateDevices())
        .filter(device => device.kind === 'videoinput' && device.deviceId)
        .map(device => ({ id: device.deviceId, label: device.label }));
      setCameras(devices);
    } catch (error) {
      console.warn('Unable to list cameras:', error);
    }
  };

  const stopCurrentScanner = async () => {
    if (scannerRef.current) {
      try {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop();
        }
        await scannerRef.current.clear();
      } catch (e) {
        console.warn('Error clearing scanner instance:', e);
      }
      scannerRef.current = null;
    }
    setIsScanning(false);
  };

  const stopScanner = () => queueCameraOperation(stopCurrentScanner);

  const handleBarcodeDecoded = useCallback(
    async (decodedText: string, formatHint?: string) => {
      if (!decodedText || !decodedText.trim()) return;
      const cleanText = decodedText.trim();

      // Debounce identical scans within 2.2 seconds
      const now = Date.now();
      if (
        lastScannedTimeRef.current.code === cleanText &&
        now - lastScannedTimeRef.current.time < 2200
      ) {
        return;
      }
      lastScannedTimeRef.current = { code: cleanText, time: now };

      playBeep(true);

      const parsed = parseBarcode(cleanText, formatHint);
      setIsLookingUp(true);

      // Lookup product from context
      const lookupRes = await lookupBarcode(cleanText);
      setIsLookingUp(false);

      const matched = lookupRes.found ? lookupRes.product : undefined;

      const payload: ScanPayload = {
        barcode: cleanText,
        parsed,
        product: matched,
      };

      if (lookupRes.error){setErrorMessage(lookupRes.message || 'تعذر البحث عن الباركود');return;}
      if (!matched && unknownAction==='create' && !['/products/new','/inventory/new'].includes(window.location.pathname)) {
        await stopScanner();onClose();beginNewScannedProduct(cleanText,navigate);return;
      }
      if (isContinuous) {
        // Fast continuous mode: fire callback directly
        onScanSuccess(cleanText);
        if (onScanPayload) {
          onScanPayload(payload);
        }
        setScannedResult({
          rawCode: cleanText,
          parsed,
          matchedProduct: matched,
        });
      } else {
        // Inspection mode: show result card for confirmation
        setScannedResult({
          rawCode: cleanText,
          parsed,
          matchedProduct: matched,
        });
      }
    },
    [isContinuous, lookupBarcode, onScanPayload, onScanSuccess, playBeep, unknownAction, navigate, onClose]
  );

  const startScanner = async (cameraIdOverride?: string) => {
    setErrorMessage('');
    try {
      // 1. Ensure container exists
      const container = document.getElementById(containerId);
      if (!container) {
        setIsScanning(false);
        return;
      }

      await stopCurrentScanner();

      // 2. Full spectrum barcode formats for Egyptian FMCG & GS1
      const formatsToSupport = [
        Html5QrcodeSupportedFormats.QR_CODE,
        Html5QrcodeSupportedFormats.DATA_MATRIX,
        Html5QrcodeSupportedFormats.EAN_13,
        Html5QrcodeSupportedFormats.EAN_8,
        Html5QrcodeSupportedFormats.UPC_A,
        Html5QrcodeSupportedFormats.UPC_E,
        Html5QrcodeSupportedFormats.CODE_128,
        Html5QrcodeSupportedFormats.CODE_39,
        Html5QrcodeSupportedFormats.ITF,
      ];

      const html5QrCode = new Html5Qrcode(containerId, {
        formatsToSupport,
        verbose: false,
      });
      scannerRef.current = html5QrCode;

      const config = {
        fps: 15,
        qrbox: { width: 280, height: 180 },
        aspectRatio: 1.45,
      };

      const cameraParam = cameraIdOverride || { facingMode: 'environment' };

      await html5QrCode.start(
        cameraParam,
        config,
        (decodedText: string, result: any) => {
          const formatName = result?.result?.format?.formatName;
          handleBarcodeDecoded(decodedText, formatName);
        },
        () => {
          // Standard frame scan progress (no barcode in frame)
        }
      );

      const settings = html5QrCode.getRunningTrackSettings();
      const activeId = settings.deviceId || cameraIdOverride || '';
      setSelectedCameraId(activeId);
      setIsScanning(true);

      await refreshCameras();
    } catch (err: any) {
      console.warn('Camera scan initialization failed:', err);
      setSelectedCameraId('');
      await stopCurrentScanner();
      await refreshCameras();

      if (err?.name === 'NotAllowedError' || err?.message?.includes('Permission denied')) {
        setErrorMessage(
          'لم يتم السماح باستخدام الكاميرا. يرجى تفعيل إذن الكاميرا من إعدادات المتصفح أو إدخال كود الصنف يدوياً.'
        );
      } else if (
        location.protocol !== 'https:' &&
        location.hostname !== 'localhost' &&
        location.hostname !== '127.0.0.1'
      ) {
        setErrorMessage(
          'تشغيل الكاميرا يتطلب اتصالاً آمناً (HTTPS) في المتصفحات الحديثة. يمكنك استخدام لوحة الإدخال اليدوي للباركود أدناه.'
        );
      } else if (err?.name === 'NotFoundError' || err?.message?.includes('Requested device not found')) {
        setErrorMessage('تعذر العثور على كاميرا متصلة بالجهاز. يرجى كتابة الباركود يدوياً.');
      } else {
        setErrorMessage('تعذر بدء تشغيل الكاميرا حالياً. يرجى استخدام الإدخال اليدوي بالأسفل.');
      }
    }
  };

  useEffect(() => {
    if (isOpen) {
      const timer = setTimeout(() => {
        void queueCameraOperation(() => startScanner(preferredCameraRef.current));
      }, 250);
      return () => {
        clearTimeout(timer);
        stopScanner();
      };
    } else {
      stopScanner();
      setScannedResult(null);
    }
  }, [isOpen]);

  const handleCameraChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newId = e.target.value;
    preferredCameraRef.current = newId;
    void queueCameraOperation(() => startScanner(newId));
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    handleBarcodeDecoded(manualCode.trim(), 'MANUAL_ENTRY');
    setManualCode('');
  };

  const handleConfirmResult = () => {
    if (!scannedResult) return;
    const targetCode = scannedResult.parsed.primaryCode || scannedResult.rawCode;
    onScanSuccess(scannedResult.rawCode);
    if (onScanPayload) {
      onScanPayload({
        barcode: scannedResult.rawCode,
        parsed: scannedResult.parsed,
        product: scannedResult.matchedProduct,
      });
    }
    setScannedResult(null);
    onClose();
  };

  const handleAddNewProductWithParsed = () => {
    if (!scannedResult) return;
    stopScanner();
    onClose();
    beginNewScannedProduct(scannedResult.rawCode,navigate);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/65 backdrop-blur-xs">
      <div className="bg-white rounded-2xl max-w-lg w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150 text-right overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-slate-100 bg-slate-50/70">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-xs">
              <Camera className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm sm:text-base font-bold text-slate-900">{title}</h3>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 font-bold">
                  الجيل الذكي GS1
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              onClick={() => setIsMuted(prev => !prev)}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors"
              title={isMuted ? 'تفعيل الصوت' : 'كتم الصوت'}
              aria-label="التحكم بالصوت"
            >
              {isMuted ? <VolumeX className="w-4 h-4 text-rose-500" /> : <Volume2 className="w-4 h-4 text-emerald-600" />}
            </button>

            <button
              onClick={() => {
                stopScanner();
                onClose();
              }}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors"
              aria-label="إغلاق المسح"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Viewfinder Controls Toolbar */}
        <div className="px-4 py-2.5 bg-slate-100/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          {/* Camera Selector Dropdown */}
          <div className="flex items-center gap-1.5 flex-1 min-w-[180px]">
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
            <select
              value={selectedCameraId}
              onChange={handleCameraChange}
              aria-label="اختيار الكاميرا"
              disabled={cameras.length === 0 || (cameras.length === 1 && selectedCameraId === cameras[0].id)}
              className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-xs text-slate-700 font-medium focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              {cameras.length === 0 ? (
                <option value="">الكاميرا الافتراضية للمتصفح</option>
              ) : (
                <>
                  {!cameras.some(cam => cam.id === selectedCameraId) && (
                    <option value="" disabled>اختر كاميرا</option>
                  )}
                  {cameras.map((cam, index) => (
                    <option key={cam.id} value={cam.id}>
                      {cameraLabel(cam.label, index)}
                    </option>
                  ))}
                </>
              )}
            </select>
          </div>

          {/* Continuous Scanning Mode Toggle */}
          <label className="flex items-center gap-2 cursor-pointer select-none px-2 py-1 bg-white rounded-lg border border-slate-200 hover:border-indigo-300 transition-colors">
            <input
              type="checkbox"
              checked={isContinuous}
              onChange={e => setIsContinuous(e.target.checked)}
              className="rounded text-indigo-600 focus:ring-indigo-500 w-3.5 h-3.5"
            />
            <span className="font-semibold text-slate-700">مسح متتابع سريع</span>
          </label>
        </div>

        {/* Viewfinder Area */}
        <div className="relative bg-slate-950 flex-1 min-h-[240px] max-h-[300px] flex items-center justify-center overflow-hidden">
          <div id={containerId} className="w-full h-full" />

          {/* High-Tech Aiming Reticle with Sweeping Line */}
          {isScanning && !errorMessage && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="w-64 h-40 sm:w-72 sm:h-44 border-2 border-indigo-400/80 rounded-2xl relative shadow-[0_0_20px_rgba(99,102,241,0.25)] overflow-hidden">
                {/* Reticle corner markers */}
                <div className="absolute top-0 left-0 w-4 h-4 border-t-4 border-l-4 border-emerald-400 rounded-tl-lg" />
                <div className="absolute top-0 right-0 w-4 h-4 border-t-4 border-r-4 border-emerald-400 rounded-tr-lg" />
                <div className="absolute bottom-0 left-0 w-4 h-4 border-b-4 border-l-4 border-emerald-400 rounded-bl-lg" />
                <div className="absolute bottom-0 right-0 w-4 h-4 border-b-4 border-r-4 border-emerald-400 rounded-br-lg" />

                {/* Animated laser scanner line */}
                <div className="w-full h-0.5 bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_8px_#34d399] animate-[scannerSweep_2s_ease-in-out_infinite]" />
              </div>

              <div className="absolute bottom-3 text-center bg-black/60 backdrop-blur-xs text-white/90 text-[11px] font-medium px-3 py-1 rounded-full border border-white/10">
                ضع الباركود أو الـ QR داخل الإطار الأخضر
              </div>
            </div>
          )}

          {/* Camera Error overlay */}
          {!isScanning && errorMessage && (
            <div className="p-5 text-center text-rose-100 max-w-sm">
              <div className="w-12 h-12 rounded-2xl bg-rose-500/20 text-rose-300 flex items-center justify-center mx-auto mb-2.5 border border-rose-500/30">
                <AlertCircle className="w-6 h-6" />
              </div>
              <p className="text-xs leading-relaxed font-semibold">{errorMessage}</p>
              <button
                onClick={() => startScanner()}
                className="mt-3.5 inline-flex items-center gap-1.5 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-bold transition-colors border border-slate-700"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>إعادة تشغيل الكاميرا</span>
              </button>
            </div>
          )}
        </div>

        {/* Scan Result Card (Intelligent inspection) */}
        {scannedResult && (
          <div className="p-4 bg-slate-50 border-t border-slate-200 animate-in fade-in duration-200">
            <div className="bg-white rounded-xl p-3.5 border border-slate-200 shadow-xs">
              <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                    scannedResult.matchedProduct
                      ? 'bg-emerald-50 text-emerald-600 border border-emerald-100'
                      : 'bg-amber-50 text-amber-600 border border-amber-100'
                  }`}>
                    {scannedResult.matchedProduct ? <CheckCircle2 className="w-4 h-4" /> : <HelpCircle className="w-4 h-4" />}
                  </div>
                  <div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                      {scannedResult.parsed.detectedFormat}
                    </span>
                    <h4 className="text-xs sm:text-sm font-bold text-slate-900 mt-0.5">
                      {scannedResult.matchedProduct
                        ? scannedResult.matchedProduct.name
                        : 'صنف غير مسجل في المخزن حالياً'}
                    </h4>
                  </div>
                </div>

                <div className="text-left font-mono text-xs text-slate-500 dir-ltr font-bold">
                  {scannedResult.parsed.primaryCode || scannedResult.rawCode}
                </div>
              </div>

              {/* Product Match Info */}
              {scannedResult.matchedProduct && (
                <div className="mt-2.5 grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                  <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                    <span className="text-slate-400 text-[10px] block">الماركة / الفئة</span>
                    <span className="font-bold text-slate-800">{scannedResult.matchedProduct.brand}</span>
                  </div>
                  <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                    <span className="text-slate-400 text-[10px] block">الرصيد المتاح</span>
                    <span className="font-bold text-emerald-600">
                      {scannedResult.matchedProduct.quantity} {scannedResult.matchedProduct.unit}
                    </span>
                  </div>
                  <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                    <span className="text-slate-400 text-[10px] block">سعر البيع</span>
                    <span className="font-bold text-indigo-600">
                      {scannedResult.matchedProduct.salePrice} ج.م
                    </span>
                  </div>
                </div>
              )}

              {/* GS1 Parsed Attributes (Batch / Expiry) */}
              {scannedResult.parsed.gs1Data && (
                <div className="mt-2.5 flex flex-wrap gap-2 text-[11px]">
                  {scannedResult.parsed.gs1Data.batchNumber && (
                    <div className="flex items-center gap-1.5 px-2.5 py-1 bg-indigo-50 text-indigo-700 rounded-md font-semibold border border-indigo-100">
                      <Layers className="w-3 h-3" />
                      <span>رقم التشغيلة: {scannedResult.parsed.gs1Data.batchNumber}</span>
                    </div>
                  )}
                  {scannedResult.parsed.gs1Data.expirationDate && (
                    <div className="flex items-center gap-1.5 px-2.5 py-1 bg-amber-50 text-amber-700 rounded-md font-semibold border border-amber-100">
                      <Calendar className="w-3 h-3" />
                      <span>تاريخ الصلاحية: {scannedResult.parsed.gs1Data.expirationDate}</span>
                    </div>
                  )}
                  {scannedResult.parsed.gs1Data.productionDate && (
                    <div className="flex items-center gap-1.5 px-2.5 py-1 bg-emerald-50 text-emerald-700 rounded-md font-semibold border border-emerald-100">
                      <Calendar className="w-3 h-3" />
                      <span>تاريخ الإنتاج: {scannedResult.parsed.gs1Data.productionDate}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Action Buttons for Scanned Card */}
              <div className="mt-3 flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                {scannedResult.matchedProduct ? (
                  <button
                    onClick={handleConfirmResult}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition-colors flex items-center gap-1.5 shadow-xs"
                  >
                    <span>تأكيد واستخدام الصنف</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <>
                    <button
                      onClick={handleAddNewProductWithParsed}
                      className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition-colors flex items-center gap-1.5 shadow-xs"
                    >
                      <PlusCircle className="w-3.5 h-3.5" />
                      <span>إضافة كصنف جديد بالبيانات</span>
                    </button>
                    <button
                      onClick={handleConfirmResult}
                      className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors"
                    >
                      استخدام الكود فقط
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Manual Barcode Entry Fallback Form */}
        <form onSubmit={handleManualSubmit} className="p-4 border-t border-slate-100 bg-white">
          <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <Keyboard className="w-3.5 h-3.5 text-slate-500" />
              <span>إدخال الباركود يدوياً أو بقارئ ليزر خارجي (USB)</span>
            </span>
            <span className="text-[11px] text-slate-400 font-normal">اضغط Enter بعد الإدخال</span>
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={manualCode}
              onChange={e => setManualCode(e.target.value)}
              placeholder="مثال: 6221001010111 أو الصق رمز GS1"
              className="flex-1 px-3.5 py-2 text-xs sm:text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              dir="ltr"
            />
            <button
              type="submit"
              className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold rounded-xl transition-colors shadow-xs"
            >
              بحث
            </button>
          </div>
        </form>

        {/* Footer */}
        <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
          <span>يدعم قارئ الباركود اللاسلكي والـ USB المباشر</span>
          <button
            type="button"
            onClick={() => {
              stopScanner();
              onClose();
            }}
            className="px-3.5 py-1.5 text-xs font-bold text-slate-600 bg-slate-200/80 hover:bg-slate-200 rounded-xl transition-colors"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
};
