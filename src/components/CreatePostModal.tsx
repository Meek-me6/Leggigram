import { useEffect, useState } from 'react'
import { X, ImagePlus, Loader2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/auth'
import { cn, compressImage, IMAGE_MAX_MB } from '@/lib/utils'
import type { PostSection } from '@/lib/database.types'

interface Props {
  onClose: () => void
  defaultSection?: PostSection
}

const SECTION_META: Record<PostSection, { label: string; emoji: string }> = {
  campus_gist: { label: 'Campus Gist', emoji: '💬' },
  scoop: { label: 'Scoop', emoji: '✍️' },
  news: { label: 'News', emoji: '📰' },
}

export default function CreatePostModal({ onClose, defaultSection = 'campus_gist' }: Props) {
  const { profile, sessionToken, isAdmin } = useAuth()
  // Scoop is the administration's verse column — admins only. The
  // create_post() RPC enforces the same rule server-side.
  const sections: PostSection[] = isAdmin
    ? ['campus_gist', 'scoop', 'news']
    : ['campus_gist', 'news']

  const [section, setSection] = useState<PostSection>(
    sections.includes(defaultSection) ? defaultSection : sections[0]
  )
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [imagePreview, setImagePreview] = useState<string | null>(null)
  const [imageInfo, setImageInfo] = useState<string | null>(null)
  const [compressing, setCompressing] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Never leak blob URLs when the modal closes or swaps previews.
  useEffect(() => {
    return () => {
      if (imagePreview) URL.revokeObjectURL(imagePreview)
    }
  }, [imagePreview])

  const clearImage = () => {
    if (imagePreview) URL.revokeObjectURL(imagePreview)
    setImageFile(null)
    setImagePreview(null)
    setImageInfo(null)
  }

  const handleImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    setError(null)

    // Videos are intentionally unsupported: they take too much storage space.
    if (!file.type.startsWith('image/')) {
      setError('Only image uploads are allowed. Videos are not supported.')
      e.target.value = ''
      return
    }

    setCompressing(true)

    try {
      const compressed = await compressImage(file)
      const originalMb = (file.size / 1024 / 1024).toFixed(1)
      const compressedMb = (compressed.size / 1024 / 1024).toFixed(1)
      clearImage()
      setImageFile(compressed)
      setImagePreview(URL.createObjectURL(compressed))
      setImageInfo(
        originalMb === compressedMb
          ? `${compressedMb} MB`
          : `${compressedMb} MB (down from ${originalMb} MB)`
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not process image.')
    } finally {
      setCompressing(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!profile || !sessionToken || !content.trim()) return
    setError(null)
    setSubmitting(true)

    let image_url: string | null = null
    let image_path: string | null = null

    if (imageFile) {
      // path stays under posts/<user>/… so the storage upload policy matches
      const ext = imageFile.name.split('.').pop() ?? 'jpg'
      const path = `posts/${profile.id}/${Date.now()}.${ext}`
      const { error: uploadError } = await supabase.storage
        .from('post-images')
        .upload(path, imageFile, { upsert: false })

      if (uploadError) {
        setError(`Upload failed: ${uploadError.message}`)
        setSubmitting(false)
        return
      }

      const { data: urlData } = supabase.storage.from('post-images').getPublicUrl(path)
      image_url = urlData.publicUrl
      image_path = path
    }

    const { error: rpcError } = await supabase.rpc('create_post', {
      p_session: sessionToken,
      p_section: section,
      p_title: title.trim() || null,
      p_content: content.trim(),
      p_image_url: image_url,
      p_image_path: image_path,
    })

    setSubmitting(false)
    if (rpcError) {
      setError(rpcError.message)
      return
    }

    onClose()
    window.dispatchEvent(new CustomEvent('leggigram:post-created', { detail: { section } }))
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl z-10 flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-brand-100">
          <h3 className="font-bold text-gray-800">Create a Post ✨</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-brand-500 transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto">
          <div className="px-6 py-4 space-y-4">
            {/* Section tabs */}
            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">
                Section
              </label>
              <div className="flex gap-2 flex-wrap">
                {sections.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSection(s)}
                    className={cn(
                      'flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all',
                      section === s
                        ? 'bg-brand-500 text-white border-brand-500 shadow-sm'
                        : 'bg-brand-50 text-gray-600 border-brand-200 hover:border-brand-400'
                    )}
                  >
                    <span>{SECTION_META[s].emoji}</span> {SECTION_META[s].label}
                  </button>
                ))}
              </div>
            </div>

            {/* Title (optional) */}
            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">
                Title (optional)
              </label>
              <input
                type="text"
                value={title}
                maxLength={120}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Give it a headline…"
                className="w-full px-4 py-3 rounded-xl border border-brand-200 bg-brand-50/50 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-transparent"
              />
            </div>

            {/* Content */}
            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">
                Content *
              </label>
              <textarea
                value={content}
                maxLength={5000}
                onChange={(e) => setContent(e.target.value)}
                placeholder={
                  section === 'scoop'
                    ? 'Speak in verse… 🖊️'
                    : 'What\'s the gist? 👀'
                }
                required
                rows={5}
                className="w-full px-4 py-3 rounded-xl border border-brand-200 bg-brand-50/50 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-transparent resize-none"
              />
            </div>

            {/* Image upload */}
            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">
                Image (optional) <span className="normal-case font-normal text-gray-400">— max {IMAGE_MAX_MB} MB</span>
              </label>
              {imagePreview ? (
                <div className="relative rounded-2xl overflow-hidden">
                  <img src={imagePreview} alt="preview" className="w-full h-40 object-cover" />
                  <button
                    type="button"
                    onClick={clearImage}
                    className="absolute top-2 right-2 w-7 h-7 bg-white/90 rounded-full flex items-center justify-center text-gray-500 hover:text-brand-500 shadow"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                  {imageInfo && (
                    <span className="absolute bottom-2 left-2 bg-black/50 text-white text-xs px-2 py-0.5 rounded-full">
                      {imageInfo}
                    </span>
                  )}
                </div>
              ) : (
                <label className={cn(
                  'flex items-center justify-center gap-2 w-full h-24 rounded-2xl border-2 border-dashed border-brand-200 bg-brand-50/50 text-sm text-brand-400 font-medium transition',
                  compressing ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer hover:bg-brand-50'
                )}>
                  {compressing ? (
                    <><Loader2 className="w-5 h-5 animate-spin" /> Compressing…</>
                  ) : (
                    <><ImagePlus className="w-5 h-5" /> Upload an image</>
                  )}
                  <input type="file" accept="image/*" onChange={handleImage} className="hidden" disabled={compressing} />
                </label>
              )}
            </div>

            {error && (
              <p className="text-sm text-red-500 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5">{error}</p>
            )}
          </div>

          {/* Footer */}
          <div className="px-6 py-4 border-t border-brand-100 flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 rounded-2xl border border-brand-200 text-gray-600 font-semibold text-sm hover:bg-brand-50 transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!content.trim() || submitting || compressing}
              className="flex-1 py-3 rounded-2xl bg-gradient-to-r from-brand-500 to-accent-500 text-white font-semibold text-sm shadow-md hover:shadow-lg transition disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {submitting ? (
                <><Loader2 className="w-4 h-4 animate-spin" /> Posting…</>
              ) : (
                'Post It 🌸'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
