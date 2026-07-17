import { useState, useRef, useCallback } from 'react';
import api from '../api/client';
import { toast } from '../stores/toastStore';

export interface SubSearchResult {
  id: string;
  fileId: number;
  language: string;
  release: string;
  downloadCount: number;
  hearingImpaired: boolean;
  fromTrusted: boolean;
}

interface UseSubtitleControlsOptions {
  mediaId: string | undefined;
}

export function useSubtitleControls({ mediaId }: UseSubtitleControlsOptions) {
  const [selectedSubtitle, setSelectedSubtitle] = useState(-1);
  const [showSubSettings, setShowSubSettings] = useState(false);
  const [showSubSearch, setShowSubSearch] = useState(false);
  const [subSearchResults, setSubSearchResults] = useState<SubSearchResult[]>([]);
  const [subSearchLoading, setSubSearchLoading] = useState(false);
  const [subDownloading, setSubDownloading] = useState<number | null>(null);
  const [isDraggingSub, setIsDraggingSub] = useState(false);
  const subDragStart = useRef<{ y: number; offsetRem: number } | null>(null);

  /** Toggle the OpenSubtitles search panel and trigger a search. */
  const toggleSubSearch = useCallback(() => {
    if (showSubSearch) {
      setShowSubSearch(false);
      return;
    }
    setShowSubSearch(true);
    setSubSearchLoading(true);
    setSubSearchResults([]);
    api.get(`/subtitles/search/${mediaId}`)
      .then(({ data }) => setSubSearchResults(data.results || []))
      .catch((err) => {
        console.error('Subtitle search failed:', err);
        setSubSearchResults([]);
        toast.error('Subtitle search failed — check your OpenSubtitles API key in Settings.');
      })
      .finally(() => setSubSearchLoading(false));
  }, [showSubSearch, mediaId]);

  /** Start downloading a subtitle file. Returns a promise that resolves with the API data. */
  const downloadSubtitle = useCallback((result: SubSearchResult) => {
    setSubDownloading(result.fileId);
    return api.post(`/subtitles/download/${mediaId}`, {
      fileId: result.fileId,
      language: result.language,
      release: result.release,
    }).then(({ data }) => {
      setShowSubSearch(false);
      toast.success('Subtitle downloaded.');
      return data as { savePath: string; label: string; trackIndex: number };
    }).catch((err) => {
      console.error('Download failed:', err);
      toast.error('Subtitle download failed — OpenSubtitles login may be required.');
      throw err;
    }).finally(() => setSubDownloading(null));
  }, [mediaId]);

  /** Begin a subtitle-overlay drag gesture. Call from onMouseDown on the subtitle element. */
  const startSubDrag = useCallback((clientY: number, currentOffsetRem: number) => {
    subDragStart.current = { y: clientY, offsetRem: currentOffsetRem };
    setIsDraggingSub(true);
  }, []);

  /** End a subtitle-overlay drag gesture. */
  const endSubDrag = useCallback(() => {
    subDragStart.current = null;
    setIsDraggingSub(false);
  }, []);

  return {
    // State
    selectedSubtitle,
    setSelectedSubtitle,
    showSubSettings,
    setShowSubSettings,
    showSubSearch,
    setShowSubSearch,
    subSearchResults,
    subSearchLoading,
    subDownloading,
    isDraggingSub,
    subDragStart,

    // Actions
    toggleSubSearch,
    downloadSubtitle,
    startSubDrag,
    endSubDrag,
  };
}
