"use strict";

const $ = (id) => document.getElementById(id);
const dropzone = $("dropzone");
const fileInput = $("fileInput");
const fileInfo = $("fileInfo");
const fileName = $("fileName");
const fileDetails = $("fileDetails");
const preview = $("preview");
const convertBtn = $("convertBtn");
const progressWrap = $("progressWrap");
const progressBar = $("progressBar");
const statusText = $("statusText");
const result = $("result");
const audioPreview = $("audioPreview");
const downloadBtn = $("downloadBtn");
const errorText = $("errorText");
const formatSelect = $("format");
const bitrateField = $("bitrateField");

let selectedFile = null;
let previewUrl = null;
let resultUrl = null;
let converting = false;

function formatBytes(bytes) {
  if (bytes < 1024) return bytes + " B";
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = units[0];
  for (let i = 1; i < units.length && value >= 1024; i++) {
    value /= 1024;
    unit = units[i];
  }
  return value.toFixed(value >= 100 ? 0 : 1) + " " + unit;
}

function formatDuration(seconds) {
  if (!isFinite(seconds)) return "";
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return m + ":" + String(s).padStart(2, "0");
}

function setProgress(percent, text) {
  progressWrap.hidden = false;
  progressBar.style.width = Math.max(0, Math.min(100, percent)) + "%";
  if (text) statusText.textContent = text;
}

function showError(message) {
  errorText.textContent = message;
  errorText.hidden = false;
  progressWrap.hidden = true;
}

function clearError() {
  errorText.hidden = true;
  errorText.textContent = "";
}

function selectFile(file) {
  clearError();
  result.hidden = true;
  if (!file) return;
  if (file.size > 500 * 1024 * 1024) {
    showError("الملف كبير جدًا للتحويل داخل المتصفح (أكثر من 500MB). جرّب ملفًا أصغر أو قصّه أولًا.");
    return;
  }
  selectedFile = file;
  fileName.textContent = file.name;
  fileDetails.textContent = formatBytes(file.size);
  fileInfo.hidden = false;
  convertBtn.disabled = false;

  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = URL.createObjectURL(file);
  if (file.type.startsWith("video/")) {
    preview.src = previewUrl;
    preview.hidden = false;
    preview.onloadedmetadata = () => {
      fileDetails.textContent =
        formatBytes(file.size) + " · المدة " + formatDuration(preview.duration);
    };
  } else {
    preview.hidden = true;
    preview.removeAttribute("src");
  }
}

dropzone.addEventListener("click", () => fileInput.click());
dropzone.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    fileInput.click();
  }
});
fileInput.addEventListener("change", () => selectFile(fileInput.files[0]));
$("clearBtn").addEventListener("click", () => {
  selectedFile = null;
  fileInput.value = "";
  fileInfo.hidden = true;
  preview.hidden = true;
  result.hidden = true;
  convertBtn.disabled = true;
  dropzone.focus();
});

["dragenter", "dragover"].forEach((eventName) =>
  dropzone.addEventListener(eventName, (e) => {
    e.preventDefault();
    dropzone.classList.add("dragging");
  })
);
["dragleave", "drop"].forEach((eventName) =>
  dropzone.addEventListener(eventName, (e) => {
    e.preventDefault();
    dropzone.classList.remove("dragging");
  })
);
dropzone.addEventListener("drop", (e) => {
  const file = e.dataTransfer.files && e.dataTransfer.files[0];
  if (file) selectFile(file);
});

formatSelect.addEventListener("change", () => {
  bitrateField.style.display = formatSelect.value === "mp3" ? "" : "none";
});

function sliceBuffer(ctx, buffer, startSec, endSec) {
  const start = Math.max(0, Math.floor(startSec * buffer.sampleRate));
  const end = endSec > 0
    ? Math.min(buffer.length, Math.floor(endSec * buffer.sampleRate))
    : buffer.length;
  if (end <= start) throw new Error("وقت النهاية لازم يكون أكبر من وقت البداية.");
  if (start === 0 && end === buffer.length) return buffer;
  const sliced = ctx.createBuffer(buffer.numberOfChannels, end - start, buffer.sampleRate);
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    sliced.copyToChannel(buffer.getChannelData(ch).subarray(start, end), ch);
  }
  return sliced;
}

function floatTo16BitPCM(input) {
  const output = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    output[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return output;
}

function encodeWav(buffer) {
  const channels = Math.min(2, buffer.numberOfChannels);
  const length = buffer.length * channels * 2 + 44;
  const arrayBuffer = new ArrayBuffer(length);
  const view = new DataView(arrayBuffer);
  const writeString = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeString(0, "RIFF");
  view.setUint32(4, length - 8, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, length - 44, true);

  const channelData = [];
  for (let ch = 0; ch < channels; ch++) channelData.push(buffer.getChannelData(ch));
  let offset = 44;
  for (let i = 0; i < buffer.length; i++) {
    for (let ch = 0; ch < channels; ch++) {
      const s = Math.max(-1, Math.min(1, channelData[ch][i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([arrayBuffer], { type: "audio/wav" });
}

async function encodeMp3(buffer, bitrate, onProgress) {
  if (typeof lamejs === "undefined") {
    throw new Error("تعذر تحميل مكوّن MP3. تحقق من اتصالك بالإنترنت أو اختر صيغة WAV.");
  }
  const channels = Math.min(2, buffer.numberOfChannels);
  const encoder = new lamejs.Mp3Encoder(channels, buffer.sampleRate, bitrate);
  const left = floatTo16BitPCM(buffer.getChannelData(0));
  const right = channels > 1 ? floatTo16BitPCM(buffer.getChannelData(1)) : null;
  const parts = [];
  const blockSize = 1152 * 32;
  for (let i = 0; i < left.length; i += blockSize) {
    const leftChunk = left.subarray(i, i + blockSize);
    const encoded = right
      ? encoder.encodeBuffer(leftChunk, right.subarray(i, i + blockSize))
      : encoder.encodeBuffer(leftChunk);
    if (encoded.length > 0) parts.push(new Uint8Array(encoded));
    onProgress(i / left.length);
    // Yield so the progress bar can repaint on long files.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  const flushed = encoder.flush();
  if (flushed.length > 0) parts.push(new Uint8Array(flushed));
  return new Blob(parts, { type: "audio/mpeg" });
}

convertBtn.addEventListener("click", async () => {
  if (!selectedFile || converting) return;
  converting = true;
  convertBtn.disabled = true;
  result.hidden = true;
  clearError();

  try {
    setProgress(5, "جارٍ قراءة الملف…");
    const arrayBuffer = await selectedFile.arrayBuffer();

    setProgress(15, "جارٍ استخراج الصوت من الفيديو…");
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) throw new Error("متصفحك لا يدعم Web Audio. جرّب Chrome أو Edge أو Safari حديثًا.");
    const ctx = new AudioCtx();
    let audioBuffer;
    try {
      audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    } catch (e) {
      throw new Error(
        "تعذر قراءة صوت هذا الملف في المتصفح. قد تكون الصيغة أو الترميز غير مدعوم — جرّب MP4 أو WebM، أو حوّل الملف أولًا بأداة أخرى."
      );
    }

    const startAt = parseFloat($("startAt").value) || 0;
    const endAt = parseFloat($("endAt").value) || 0;
    audioBuffer = sliceBuffer(ctx, audioBuffer, startAt, endAt);

    const format = formatSelect.value;
    let blob;
    if (format === "wav") {
      setProgress(60, "جارٍ إنشاء ملف WAV…");
      await new Promise((resolve) => setTimeout(resolve, 30));
      blob = encodeWav(audioBuffer);
    } else {
      const bitrate = parseInt($("bitrate").value, 10) || 192;
      blob = await encodeMp3(audioBuffer, bitrate, (ratio) => {
        setProgress(25 + ratio * 70, "جارٍ التحويل إلى MP3… " + Math.round(ratio * 100) + "٪");
      });
    }
    await ctx.close().catch(() => {});

    if (resultUrl) URL.revokeObjectURL(resultUrl);
    resultUrl = URL.createObjectURL(blob);
    const baseName = selectedFile.name.replace(/\.[^.]+$/, "") || "audio";
    audioPreview.src = resultUrl;
    downloadBtn.href = resultUrl;
    downloadBtn.download = baseName + "." + format;
    downloadBtn.textContent = "⬇️ تحميل " + baseName + "." + format + " (" + formatBytes(blob.size) + ")";
    setProgress(100, "اكتمل التحويل 🎉");
    result.hidden = false;
    result.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (err) {
    console.error(err);
    showError(err.message || "حدث خطأ غير متوقع أثناء التحويل.");
  } finally {
    converting = false;
    convertBtn.disabled = !selectedFile;
  }
});
