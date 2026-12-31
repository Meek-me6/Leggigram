export type UserRole = 'viewer' | 'poster' | 'admin'
export type PostSection = 'campus_gist' | 'scoop' | 'news'
export type ReactionType = '❤️' | '😂' | '😮' | '😢' | '🔥' | '👏'

export interface Profile {
  id: string
  username: string
  display_name: string | null
  avatar_url: string | null
  role: UserRole
  created_at: string
}

export interface Post {
  id: string
  author_id: string
  section: PostSection
  title: string | null
  content: string
  image_url: string | null
  image_path: string | null
  is_pinned: boolean
  created_at: string
  updated_at: string
  author?: Profile
  likes_count?: number
  comments_count?: number
  reactions?: ReactionSummary[]
  user_liked?: boolean
  user_reaction?: ReactionType | null
}

export interface Like {
  id: string
  post_id: string
  user_id: string
  created_at: string
}

export interface Comment {
  id: string
  post_id: string
  author_id: string
  content: string
  created_at: string
  author?: Profile
}

export interface Reaction {
  id: string
  post_id: string
  user_id: string
  emoji: ReactionType
  created_at: string
}

export interface ReactionSummary {
  emoji: ReactionType
  count: number
}

export interface Message {
  id: string
  sender_id: string
  recipient_id: string
  content: string
  read_at: string | null
  edited_at: string | null
  created_at: string
}

export interface TrendzItem {
  id: string
  author_id: string
  title: string
  description: string | null
  embed_url: string | null
  source: string | null
  created_at: string
  author?: Profile
}

export interface TrendingPost {
  id: string
  section: PostSection
  title: string | null
  content: string
  image_url: string | null
  created_at: string
  author_username: string
  author_display: string
  likes_count: number
  comments_count: number
  reactions_count: number
  score: number | null
}

// Supabase Database shape (used by the client)
export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: Profile
        Insert: Omit<Profile, 'created_at'>
        Update: Partial<Omit<Profile, 'id' | 'created_at'>>
      }
      posts: {
        Row: Post
        Insert: Omit<Post, 'id' | 'created_at' | 'updated_at' | 'author' | 'likes_count' | 'comments_count' | 'reactions' | 'user_liked' | 'user_reaction'>
        Update: Partial<Omit<Post, 'id' | 'created_at' | 'author' | 'likes_count' | 'comments_count'>>
      }
      likes: {
        Row: Like
        Insert: Omit<Like, 'id' | 'created_at'>
        Update: never
      }
      comments: {
        Row: Comment
        Insert: Omit<Comment, 'id' | 'created_at' | 'author'>
        Update: Partial<Pick<Comment, 'content'>>
      }
      reactions: {
        Row: Reaction
        Insert: Omit<Reaction, 'id' | 'created_at'>
        Update: Partial<Pick<Reaction, 'emoji'>>
      }
      trendz_items: {
        Row: TrendzItem
        Insert: Omit<TrendzItem, 'id' | 'created_at' | 'author'>
        Update: Partial<Omit<TrendzItem, 'id' | 'created_at' | 'author'>>
      }
      messages: {
        Row: Message
        Insert: Omit<Message, 'id' | 'created_at' | 'read_at' | 'edited_at'>
        Update: Partial<Pick<Message, 'read_at' | 'content' | 'edited_at'>>
      }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
  }
}
