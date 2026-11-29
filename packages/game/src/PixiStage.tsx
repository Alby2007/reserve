import { Application } from 'pixi.js';
import { useEffect, useRef } from 'react';

export function PixiStage() {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (host === null) {
      return;
    }

    let destroyed = false;
    let initialised = false;
    const app = new Application();

    const initialise = async (): Promise<void> => {
      try {
        await app.init({
          antialias: false,
          backgroundColor: 0x66795a,
          resizeTo: host,
        });
        initialised = true;

        if (destroyed) {
          app.destroy(true, true);
          return;
        }

        host.appendChild(app.canvas);
      } catch (error) {
        console.error('Failed to initialise PixiJS', error);
      }
    };

    void initialise();

    return () => {
      destroyed = true;
      if (initialised) {
        app.destroy(true, true);
      }
    };
  }, []);

  return <div className="pixi-stage" ref={hostRef} aria-label="Empty bank plot" />;
}
