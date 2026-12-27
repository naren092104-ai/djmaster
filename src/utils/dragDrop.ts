export const TRACK_DRAG_MIME = 'application/x-tamil-sound-id';

export function setDraggedTrackId(dataTransfer: DataTransfer, trackId: string): void {
  dataTransfer.setData(TRACK_DRAG_MIME, trackId);
  dataTransfer.setData('text/plain', trackId);
  dataTransfer.effectAllowed = 'copyMove';
}

export function getDraggedTrackId(dataTransfer: DataTransfer): string | null {
  const custom = dataTransfer.getData(TRACK_DRAG_MIME);
  if (custom) return custom;
  return null;
}

export function isTrackOrFileDrag(dataTransfer: DataTransfer): boolean {
  const types = Array.from(dataTransfer.types || []);
  return types.includes(TRACK_DRAG_MIME) || types.includes('Files');
}
