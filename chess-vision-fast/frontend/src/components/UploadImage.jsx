import { useCallback, useEffect, useRef, useState } from 'react'
import { detectAndMove } from '../services/api'

const OCR_ORIENTATION_OPTIONS = [
  { value: 'auto', label: 'Auto' },
  { value: 'front', label: 'White bottom' },
  { value: 'back', label: 'Black bottom' },
]

export default function UploadImage({
  onResult,
  onError,
  setStatus,
  setIsLoading,
  ocrOrientation = 'auto',
  orientation,
  onOrientationChange,
  turn,
  depth,
  isModalOpen = false,
}) {
  const inputRef = useRef(null)
  const abortRef = useRef(null)
  const [isDragging, setIsDragging] = useState(false)
  const [isUploading, setIsUploading] = useState(false)

  const effectiveOrientation = ocrOrientation || orientation || 'auto'

  useEffect(() => {
    return () => {
      if (abortRef.current) {
        abortRef.current.abort()
        abortRef.current = null
      }
    }
  }, [])

  const processFile = useCallback(
    async (file) => {
      if (!file || !file.type.startsWith('image/')) {
        const msg = 'File is not a valid image (PNG, JPG, or WebP).'
        if (setStatus) setStatus('Ready')
        if (onError) onError(msg)
        else if (onResult) onResult({ error: msg })
        return
      }

      if (abortRef.current) {
        abortRef.current.abort()
      }

      const controller = new AbortController()
      abortRef.current = controller

      setIsUploading(true)
      if (setIsLoading) setIsLoading(true)
      if (setStatus) setStatus('Analyzing image with OCR & Stockfish...')

      try {
        const data = await detectAndMove(
          file,
          controller.signal,
          effectiveOrientation,
          turn,
          depth
        )
        if (data?.error) {
          if (setStatus) setStatus(`Error: ${data.error}`)
          if (onError) onError(data.error)
          else if (onResult) onResult({ error: data.error })
        } else {
          if (setStatus) setStatus('OCR analysis completed')
          if (onResult) onResult(data)
        }
      } catch (error) {
        if (error?.name === 'AbortError') {
          if (setStatus) setStatus('Analysis cancelled')
        } else {
          const errorMsg = error?.message || 'Error processing image'
          if (setStatus) setStatus(`Error: ${errorMsg}`)
          if (onError) onError(errorMsg)
          else if (onResult) onResult({ error: errorMsg })
        }
      } finally {
        setIsUploading(false)
        if (setIsLoading) setIsLoading(false)
        if (abortRef.current === controller) {
          abortRef.current = null
        }
      }
    },
    [depth, effectiveOrientation, onError, onResult, setIsLoading, setStatus, turn]
  )

  const handleUpload = (event) => {
    const file = event.target.files?.[0]
    if (!file) return
    processFile(file)
    if (inputRef.current) inputRef.current.value = ''
  }

  const handleDragOver = (e) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(true)
  }

  const handleDragLeave = (e) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)
  }

  const handleDrop = async (e) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)
    const file = e.dataTransfer.files?.[0]
    if (file) await processFile(file)
  }

  useEffect(() => {
    async function handlePaste(e) {
      if (isModalOpen) return

      const active = document.activeElement
      if (active) {
        const tag = active.tagName?.toUpperCase()
        if (tag === 'INPUT' || tag === 'TEXTAREA' || active.isContentEditable) {
          return
        }
      }

      const items = e.clipboardData?.items
      if (!items) return
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          e.preventDefault()
          const file = item.getAsFile()
          if (file) await processFile(file)
          break
        }
      }
    }

    document.addEventListener('paste', handlePaste)
    return () => document.removeEventListener('paste', handlePaste)
  }, [isModalOpen, processFile])

  return (
    <div className="w-full space-y-2.5">
      {onOrientationChange && (
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-xs font-semibold text-slate-600">OCR Board Orientation</span>
          <div
            role="group"
            aria-label="OCR board orientation"
            className="inline-flex items-center rounded-lg bg-[#EDF2F7] p-0.5 border border-slate-200"
          >
            {OCR_ORIENTATION_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={effectiveOrientation === opt.value}
                onClick={() => onOrientationChange(opt.value)}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                  effectiveOrientation === opt.value
                    ? 'bg-white text-blue-600 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`relative rounded-xl border-2 border-dashed p-4 text-center transition-colors ${
          isDragging
            ? 'border-blue-600 bg-blue-50/70'
            : 'border-slate-300 bg-[#F8FAFC] hover:border-blue-400 hover:bg-blue-50/30'
        }`}
      >
        <div className="flex flex-col items-center justify-center gap-1.5 py-1">
          <div className="p-2 rounded-lg bg-white border border-slate-200 text-slate-500 shadow-xs">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.75}
                d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
              />
            </svg>
          </div>
          <p className="text-xs text-slate-600">
            {isUploading ? (
              <span className="font-semibold text-blue-600">Recognizing board position...</span>
            ) : (
              <>
                Drop a board screenshot, paste (Ctrl+V), or{' '}
                <label className="cursor-pointer text-blue-600 hover:text-blue-700 font-semibold underline underline-offset-2">
                  browse files
                  <input
                    ref={inputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleUpload}
                    className="hidden"
                  />
                </label>
              </>
            )}
          </p>
        </div>
      </div>
    </div>
  )
}
