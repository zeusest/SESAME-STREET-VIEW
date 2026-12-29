import { useEffect, useState } from 'react';
import { getAssetBlob } from './db';

/**
 * Safely resolves an IndexedDB asset key into an object URL and
 * revokes it automatically on unmount or when the key changes.
 */
export function useBlobUrl(blobKey?: string | null): { url: string | null; loading: boolean } {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(blobKey));

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    if (!blobKey) {
      setUrl(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    getAssetBlob(blobKey)
      .then((blob) => {
        if (!active) return;
        if (blob) {
          createdUrl = URL.createObjectURL(blob);
          setUrl(createdUrl);
        } else {
          setUrl(null);
        }
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setUrl(null);
        setLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [blobKey]);

  return { url, loading };
}
