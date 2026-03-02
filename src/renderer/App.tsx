import { useEffect, useMemo, useRef, useState } from 'react';
import './App.css';

export default function App() {
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [sources, setSources] = useState<{ id: string; name: string }[]>([]);
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [status, setStatus] = useState<string>('Idle');
  const canStart = useMemo(() => !isRecording, [isRecording]);
  const canStop = useMemo(() => isRecording, [isRecording]);

  const getCaptureApi = () => window.electron?.capture;
  const rendererLog = (...args: unknown[]) => {
    if (process.env.NODE_ENV === 'production') return;
    // eslint-disable-next-line no-console
    console.log('[capture-renderer]', ...args);
  };

  const stopTracks = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const createRecorder = (stream: MediaStream) => {
    const mimeType = [
      'video/webm; codecs=vp9',
      'video/webm; codecs=vp8',
      'video/webm',
    ].find((candidate) => MediaRecorder.isTypeSupported(candidate));

    return mimeType
      ? new MediaRecorder(stream, { mimeType })
      : new MediaRecorder(stream);
  };

  useEffect(() => {
    const loadSources = async () => {
      const captureApi = getCaptureApi();
      if (!captureApi) {
        rendererLog('capture bridge unavailable during source load');
        setStatus('Electron capture bridge unavailable');
        return;
      }

      try {
        rendererLog('loading sources');
        const screenPermissionStatus =
          await captureApi.getScreenPermissionStatus();
        rendererLog(
          'screen permission status before load',
          screenPermissionStatus,
        );

        if (
          (await captureApi.getOperatingSystem()) === 'darwin' &&
          screenPermissionStatus !== 'granted'
        ) {
          setSources([]);
          setStatus(
            'Screen recording permission is required on macOS. Enable it in System Settings, then restart the app.',
          );
          return;
        }

        const available = await captureApi.getSources();
        rendererLog('sources loaded', available);
        setSources(available);
        setSelectedSourceId((current) => current ?? available[0]?.id ?? null);
        setStatus(
          available.length > 0
            ? 'Ready to record'
            : 'No screen sources available',
        );
      } catch (err) {
        rendererLog('loadSources failed', err);
        setStatus('Failed to load screen sources');
      }
    };

    loadSources();
  }, []);

  useEffect(() => {
    const captureApi = getCaptureApi();
    if (!captureApi) return;

    rendererLog('sync selected source', selectedSourceId);
    captureApi.setSource(selectedSourceId).catch((err) => {
      rendererLog('setSource failed', err);
    });
  }, [selectedSourceId]);

  const startCapture = async () => {
    const captureApi = getCaptureApi();
    rendererLog('startCapture clicked', {
      hasCaptureApi: Boolean(captureApi),
      isRecording,
      selectedSourceId,
    });
    if (isRecording) return;
    if (!captureApi) {
      setStatus('Electron capture bridge unavailable');
      return;
    }

    setStatus('Requesting screen capture permission…');

    const os = await captureApi.getOperatingSystem();
    const isMacOS = os === 'darwin';
    rendererLog('startCapture platform', os);

    try {
      const currentSources = sources.length
        ? sources
        : await captureApi.getSources();
      rendererLog('startCapture currentSources', currentSources);
      const sourceId =
        selectedSourceId ?? (currentSources[0] ? currentSources[0].id : null);

      if (!sourceId) {
        setStatus('No screen sources available');
        return;
      }

      await captureApi.setSource(sourceId);
      const screenPermissionStatus =
        await captureApi.getScreenPermissionStatus();
      rendererLog('startCapture permission status', screenPermissionStatus);

      if (isMacOS && screenPermissionStatus !== 'granted') {
        setStatus(
          'Screen recording permission is required on macOS. Open System Settings, allow this app, then restart it.',
        );
        return;
      }

      const stream = await navigator.mediaDevices.getDisplayMedia({
        audio: false,
        video: true,
      });
      rendererLog('display media stream acquired', {
        trackCount: stream.getTracks().length,
      });

      streamRef.current = stream;
      chunksRef.current = [];

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      const recorder = createRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          rendererLog('recorder chunk', { size: event.data.size });
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        try {
          setStatus('Processing video…');
          const mimeType = recorder.mimeType || 'video/webm';
          rendererLog('recorder stopped', {
            chunkCount: chunksRef.current.length,
            mimeType,
          });
          const blob = new Blob(chunksRef.current, {
            type: mimeType,
          });
          const buffer = await blob.arrayBuffer();
          chunksRef.current = [];

          const savedPath = await captureApi.saveVideo(buffer);
          rendererLog('save result', { savedPath });
          if (!savedPath) {
            setStatus('Save cancelled');
            return;
          }

          setStatus(`Saved: ${savedPath}`);
        } catch (err) {
          rendererLog('save failed', err);
          setStatus('Failed to save recording');
        } finally {
          stopTracks();
          mediaRecorderRef.current = null;
          setIsRecording(false);
          if (videoRef.current) {
            videoRef.current.srcObject = null;
          }
        }
      };

      recorder.start();
      setIsRecording(true);
      setStatus('Recording…');
    } catch (err) {
      rendererLog('startCapture failed', err);
      stopTracks();
      mediaRecorderRef.current = null;
      setIsRecording(false);
      const e = err as { name?: string; message?: string };

      if (isMacOS && e?.name === 'NotAllowedError') {
        setStatus(
          'Screen recording permission blocked. Open System Settings, allow this app, then restart it.',
        );
        return;
      }

      const details =
        e?.name || e?.message
          ? `: ${e?.name ?? 'Error'} ${e?.message ?? ''}`
          : '';
      setStatus(`Capture failed (permission denied or unavailable)${details}`);
    }
  };

  const stopCapture = () => {
    rendererLog('stopCapture clicked', {
      recorderState: mediaRecorderRef.current?.state ?? 'missing',
    });
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === 'inactive') {
      setIsRecording(false);
      stopTracks();
      setStatus('Idle');
      return;
    }

    setStatus('Stopping…');
    recorder.stop();
  };

  return (
    <div style={{ textAlign: 'center' }}>
      <h1>Screen Capture</h1>

      <div style={{ marginBottom: 12 }}>
        <select
          value={selectedSourceId ?? ''}
          onChange={(e) => setSelectedSourceId(e.target.value)}
        >
          {sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>

      <div className="Hello" style={{ gap: 12 }}>
        <button type="button" onClick={startCapture} disabled={!canStart}>
          Start Recording
        </button>
        <button type="button" onClick={stopCapture} disabled={!canStop}>
          Stop Recording
        </button>
      </div>

      <div style={{ marginTop: 8 }}>
        <button
          type="button"
          onClick={() => getCaptureApi()?.openScreenRecordingSettings()}
        >
          Open Screen Recording Settings
        </button>
      </div>

      <div style={{ marginTop: 16 }}>
        <video
          ref={videoRef}
          style={{ maxWidth: '80vw', borderRadius: 8 }}
          muted
        />
      </div>

      <div style={{ opacity: 0.9, marginTop: 16 }}>{status}</div>
    </div>
  );
}
