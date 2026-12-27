import { useCallback, useEffect, useRef, useState } from 'react';

/** Not in every browser: without it a photo comes from the phone's own camera app. */
interface Capture {
  takePhoto(settings?: { imageWidth?: number; imageHeight?: number }): Promise<Blob>;
  getPhotoCapabilities(): Promise<{ imageWidth?: { max: number }; imageHeight?: { max: number } }>;
}
const ImageCapture = (window as unknown as { ImageCapture?: new (track: MediaStreamTrack) => Capture }).ImageCapture;

/** `off`: there is one, not asked for. `none`: the phone's own app, or files. */
type State = 'asking' | 'on' | 'off' | 'none' | 'refused';

/**
 * The camera, to take real photos: as large as the sensor gives, never a frame
 * of what is shown while one aims. It is let go of as soon as one leaves.
 */
export function useCamera() {
  const video = useRef<HTMLVideoElement>(null);
  const capture = useRef<Capture | null>(null);
  const can = Boolean(ImageCapture) && Boolean(navigator.mediaDevices?.getUserMedia);
  // On a computer, one more often has the photo already.
  const [state, setState] = useState<State>(() => (!can ? 'none' : matchMedia('(pointer: coarse)').matches ? 'asking' : 'off'));
  const [ratio, setRatio] = useState(3 / 4);
  const [taking, setTaking] = useState(false);
  const wanted = state === 'asking' || state === 'on';

  useEffect(() => {
    if (!wanted) return;
    let stream: MediaStream | null = null;
    let over = false;
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } } });
        if (over) return stream.getTracks().forEach((t) => t.stop());
        capture.current = new ImageCapture!(stream.getVideoTracks()[0]!);
        const el = video.current!;
        el.srcObject = stream;
        await el.play().catch(() => {});
        if (over) return;
        const shape = () => el.videoWidth > 0 && setRatio(el.videoWidth / el.videoHeight);
        // The phone turned: so does what it sees.
        el.addEventListener('resize', shape);
        el.addEventListener('loadedmetadata', shape);
        shape();
        setState('on');
      } catch (e) {
        if (!over) setState(e instanceof DOMException && e.name === 'NotAllowedError' ? 'refused' : 'none');
      }
    })();
    return () => {
      over = true;
      capture.current = null;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [wanted]);

  const take = useCallback(async (): Promise<Blob | null> => {
    const camera = capture.current;
    if (!camera) return null;
    setTaking(true);
    try {
      const most = await camera.getPhotoCapabilities().catch(() => null);
      const [imageWidth, imageHeight] = [most?.imageWidth?.max, most?.imageHeight?.max];
      return await (imageWidth && imageHeight ? camera.takePhoto({ imageWidth, imageHeight }).catch(() => camera.takePhoto()) : camera.takePhoto());
    } catch {
      setState('none');
      return null;
    } finally {
      setTaking(false);
    }
  }, []);
  return { video, state, ratio, taking, take, start: useCallback(() => setState('asking'), []) };
}
