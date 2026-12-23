export interface SoundTrack { index: number; codec: string; sampleRate: number; channels: number; layout: string }
export interface TrackGroup { id: string; tracks: number[]; channels: number; codec: string; sampleRate: number; layout: string }
export function soundTracks(streams: unknown[] | undefined): SoundTrack[];
export function trackGroups(tracks: SoundTrack[]): TrackGroup[];
export function pickGroup(groups: TrackGroup[], id?: string | null): TrackGroup | null;
export function groupArgs(g: TrackGroup, showinfo?: boolean): string[];
