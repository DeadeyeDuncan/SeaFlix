/**
 * Shared FFmpeg argument constants used by both the live transcode route
 * (routes/stream.ts) and the offline compression service (services/compressionService.ts).
 *
 * Keep changes here — do not inline these in either file.
 */

/** Force BT.709 color space — strips HDR/BT.2020 metadata so Safari and browsers don't reject the stream. */
export const HDR_STRIP_ARGS: string[] = [
  '-colorspace', 'bt709',
  '-color_primaries', 'bt709',
  '-color_trc', 'bt709',
];

/** Standard AAC stereo audio at 192k — used for both live transcoding and offline compression. */
export const AUDIO_AAC_STEREO_ARGS: string[] = [
  '-c:a', 'aac',
  '-ac', '2',
  '-b:a', '192k',
];

/** Output container args for live transcoding: fragmented MP4 piped to the browser. */
export const STREAM_OUTPUT_ARGS: string[] = [
  '-movflags', '+frag_keyframe+empty_moov+default_base_moof',
  '-f', 'mp4', '-',
];
