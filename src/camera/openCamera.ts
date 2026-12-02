export async function openCamera(options: {
  deviceId?: string;
  facingMode?: "user" | "environment";
  width?: number;
}): Promise<MediaStream> {
  const video: MediaTrackConstraints = {
    width: { ideal: options.width ?? 1280 },
    height: { ideal: Math.round(((options.width ?? 1280) * 3) / 4) },
  };
  if (options.deviceId) video.deviceId = { exact: options.deviceId };
  else if (options.facingMode) video.facingMode = { ideal: options.facingMode };
  return navigator.mediaDevices.getUserMedia({ audio: false, video });
}

export async function listCameras(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((device) => device.kind === "videoinput");
}
