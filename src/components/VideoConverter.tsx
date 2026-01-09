import { useState, useRef } from "react"
import { Upload, FileVideo, Download, X, Loader2 } from "lucide-react"
import { FFmpeg } from "@ffmpeg/ffmpeg"
import { fetchFile, toBlobURL } from "@ffmpeg/util"

export default function VideoConverter() {
  const [file, setFile] = useState<File | null>(null)
  const [isConverting, setIsConverting] = useState(false)
  const [progress, setProgress] = useState(0)
  const [convertedFile, setConvertedFile] = useState<string | null>(null)
  const [outputSize, setOutputSize] = useState<number>(0)
  const [error, setError] = useState<string | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [outputFormat, setOutputFormat] = useState<"mp3" | "mp4">("mp3")
  const [compressionLevel, setCompressionLevel] = useState<"low" | "medium" | "high">("medium")
  const fileInputRef = useRef<HTMLInputElement>(null)
  const ffmpegRef = useRef<FFmpeg | null>(null)
  const [ffmpegLoaded, setFfmpegLoaded] = useState(false)

  const loadFFmpeg = async () => {
    if (ffmpegRef.current) return ffmpegRef.current

    const ffmpeg = new FFmpeg()
    ffmpeg.on("log", ({ message }) => {
      console.log("[FFmpeg]", message)
    })
    ffmpeg.on("progress", ({ progress: prog }) => {
      setProgress(Math.round(prog * 100))
    })

    // Use single-threaded version (no SharedArrayBuffer required)
    const baseURL = "https://unpkg.com/@ffmpeg/core-mt@0.12.6/dist/esm"
    
    try {
      // Try multi-threaded first (faster but needs SharedArrayBuffer)
      await ffmpeg.load({
        coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, "text/javascript"),
        wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, "application/wasm"),
        workerURL: await toBlobURL(`${baseURL}/ffmpeg-core.worker.js`, "text/javascript"),
      })
    } catch {
      // Fallback to single-threaded version
      console.log("[FFmpeg] Falling back to single-threaded version")
      const stBaseURL = "https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm"
      await ffmpeg.load({
        coreURL: await toBlobURL(`${stBaseURL}/ffmpeg-core.js`, "text/javascript"),
        wasmURL: await toBlobURL(`${stBaseURL}/ffmpeg-core.wasm`, "application/wasm"),
      })
    }

    ffmpegRef.current = ffmpeg
    setFfmpegLoaded(true)
    return ffmpeg
  }

  const handleFileChange = (selectedFile: File) => {
    const isVideo = selectedFile.type.startsWith("video/")
    const isAudio = selectedFile.type.startsWith("audio/")

    if (!isVideo && !isAudio) {
      setError("Please select a valid video or audio file")
      return
    }

    setFile(selectedFile)
    setConvertedFile(null)
    setError(null)
    setProgress(0)
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(true)
  }

  const handleDragLeave = () => {
    setIsDragging(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    const droppedFile = e.dataTransfer.files[0]
    if (droppedFile) {
      handleFileChange(droppedFile)
    }
  }

  const getMediaDuration = (file: File): Promise<number> => {
    return new Promise((resolve) => {
      const isVideo = file.type.startsWith("video/")
      const element = document.createElement(isVideo ? "video" : "audio")
      element.preload = "metadata"
      element.onloadedmetadata = () => {
        URL.revokeObjectURL(element.src)
        resolve(element.duration)
      }
      element.onerror = () => resolve(60) // fallback duration
      element.src = URL.createObjectURL(file)
    })
  }

  const getCompressionBitrate = (originalSize: number, duration: number) => {
    const compressionRatios = { low: 0.9, medium: 0.6, high: 0.3 }
    const targetSize = originalSize * compressionRatios[compressionLevel]
    const bitrate = Math.floor((targetSize * 8) / duration / 1000)
    
    if (outputFormat === "mp3") {
      return Math.min(Math.max(bitrate, 32), 320)
    }
    return Math.min(Math.max(bitrate, 100), 5000)
  }

  const convertFile = async () => {
    if (!file) return

    setIsConverting(true)
    setError(null)
    setProgress(0)

    try {
      const ffmpeg = await loadFFmpeg()
      const isVideo = file.type.startsWith("video/")
      const inputExt = file.name.split('.').pop() || (isVideo ? "mp4" : "mp3")
      const inputFileName = `input.${inputExt}`
      const outputFileName = `output.${outputFormat}`

      await ffmpeg.writeFile(inputFileName, await fetchFile(file))
      const duration = await getMediaDuration(file)
      const bitrate = getCompressionBitrate(file.size, duration)

      let ffmpegArgs: string[]
      
      if (outputFormat === "mp3") {
        ffmpegArgs = [
          "-i", inputFileName,
          "-vn",
          "-c:a", "libmp3lame",
          "-b:a", `${bitrate}k`,
          "-ar", "44100",
          outputFileName
        ]
      } else {
        // MP4 compression - use copy or re-encode with available codecs
        const crf = compressionLevel === "high" ? "32" : compressionLevel === "medium" ? "28" : "23"
        ffmpegArgs = [
          "-i", inputFileName,
          "-c:v", "libx264",
          "-preset", "ultrafast",
          "-crf", crf,
          "-c:a", "aac",
          "-b:a", "128k",
          "-movflags", "+faststart",
          outputFileName
        ]
      }

      await ffmpeg.exec(ffmpegArgs)
      const data = await ffmpeg.readFile(outputFileName)
      const mimeType = outputFormat === "mp3" ? "audio/mp3" : "video/mp4"
      const blob = new Blob([data as BlobPart], { type: mimeType })
      const url = URL.createObjectURL(blob)

      setConvertedFile(url)
      setOutputSize(blob.size)

      await ffmpeg.deleteFile(inputFileName)
      await ffmpeg.deleteFile(outputFileName)
    } catch (err) {
      console.error("[FFmpeg] Conversion error:", err)
      const errorMessage = err instanceof Error ? err.message : "Unknown error"
      setError(`Failed to convert: ${errorMessage}`)
    } finally {
      setIsConverting(false)
    }
  }

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return "0 Bytes"
    const k = 1024
    const sizes = ["Bytes", "KB", "MB", "GB"]
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + " " + sizes[i]
  }

  const resetConverter = () => {
    setFile(null)
    setConvertedFile(null)
    setProgress(0)
    setError(null)
    setOutputSize(0)
    if (fileInputRef.current) {
      fileInputRef.current.value = ""
    }
  }

  const getOutputFileName = () => {
    if (!file) return `output.${outputFormat}`
    return file.name.replace(/\.[^/.]+$/, "") + `.${outputFormat}`
  }

  return (
    <div className="converter-container">
      <h1 className="converter-title">Video Converter & Compressor</h1>
      
      {/* Upload Section */}
      <div className="card">
        <h2 className="card-title">Step 1: Upload File</h2>
        <p className="card-description">
          Upload your video or audio file. Supports MP4, AVI, MOV, MP3, WAV, and more.
        </p>

        <div className="upload-controls">
          <button
            onClick={() => fileInputRef.current?.click()}
            className="btn btn-secondary"
            disabled={isConverting}
          >
            <Upload size={18} />
            Upload File
          </button>

          <div className="format-select">
            <label>Output:</label>
            <select 
              value={outputFormat} 
              onChange={(e) => setOutputFormat(e.target.value as "mp3" | "mp4")}
              disabled={isConverting}
            >
              <option value="mp3">MP3 (Audio)</option>
              <option value="mp4">MP4 (Video)</option>
            </select>
          </div>

          <div className="format-select">
            <label>Compression:</label>
            <select 
              value={compressionLevel} 
              onChange={(e) => setCompressionLevel(e.target.value as "low" | "medium" | "high")}
              disabled={isConverting}
            >
              <option value="low">Low (Larger file)</option>
              <option value="medium">Medium</option>
              <option value="high">High (Smaller file)</option>
            </select>
          </div>
        </div>

        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`drop-zone ${isDragging ? "dragging" : ""}`}
        >
          <FileVideo size={48} />
          <p>Drag & Drop a file here</p>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="video/*,audio/*"
          onChange={(e) => e.target.files?.[0] && handleFileChange(e.target.files[0])}
          style={{ display: "none" }}
        />

        {file && (
          <div className="file-info">
            <div className="file-details">
              <FileVideo size={24} />
              <div>
                <p className="file-name">{file.name}</p>
                <p className="file-size">{formatFileSize(file.size)}</p>
              </div>
            </div>
            <button onClick={resetConverter} className="btn-icon" disabled={isConverting}>
              <X size={20} />
            </button>
          </div>
        )}

        {error && (
          <div className="error-message">
            <p>{error}</p>
          </div>
        )}

        <button
          onClick={convertFile}
          disabled={!file || isConverting}
          className="btn btn-primary convert-btn"
        >
          {isConverting ? (
            <>
              <Loader2 size={18} className="spinner" />
              Converting...
            </>
          ) : (
            "Convert & Compress"
          )}
        </button>
      </div>

      {/* Progress Section */}
      {isConverting && (
        <div className="card">
          <h2 className="card-title">Step 2: Converting</h2>
          <div className="progress-container">
            <div className="progress-header">
              <span>Progress</span>
              <span>{progress}%</span>
            </div>
            <div className="progress-bar">
              <div className="progress-fill" style={{ width: `${progress}%` }} />
            </div>
          </div>
          <p className="card-description">
            {!ffmpegLoaded ? "Loading FFmpeg..." : "Processing your file..."}
          </p>
        </div>
      )}

      {/* Download Section */}
      {convertedFile && (
        <div className="card success-card">
          <h2 className="card-title">Step 3: Download</h2>
          <p className="card-description">
            Your file is ready! Size: {formatFileSize(outputSize)}
          </p>

          {file && outputSize < file.size && (
            <div className="compression-result">
              ✓ Compressed by {Math.round((1 - outputSize / file.size) * 100)}% 
              ({formatFileSize(file.size)} → {formatFileSize(outputSize)})
            </div>
          )}

          <div className="download-controls">
            <a href={convertedFile} download={getOutputFileName()} className="btn btn-primary">
              <Download size={18} />
              Download {outputFormat.toUpperCase()}
            </a>
            <button onClick={resetConverter} className="btn btn-secondary">
              Convert Another
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
