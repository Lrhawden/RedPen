export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      ai_calls: {
        Row: {
          cache_read_tokens: number | null
          cache_write_tokens: number | null
          cost_credits: number | null
          cost_source: string | null
          cost_usd: number | null
          created_at: string
          error: string | null
          id: string
          input_tokens: number | null
          job_id: string | null
          kind: string | null
          latency_ms: number | null
          model: string | null
          ok: boolean | null
          output_tokens: number | null
          role: string | null
          teacher_id: string
        }
        Insert: {
          cache_read_tokens?: number | null
          cache_write_tokens?: number | null
          cost_credits?: number | null
          cost_source?: string | null
          cost_usd?: number | null
          created_at?: string
          error?: string | null
          id?: string
          input_tokens?: number | null
          job_id?: string | null
          kind?: string | null
          latency_ms?: number | null
          model?: string | null
          ok?: boolean | null
          output_tokens?: number | null
          role?: string | null
          teacher_id: string
        }
        Update: {
          cache_read_tokens?: number | null
          cache_write_tokens?: number | null
          cost_credits?: number | null
          cost_source?: string | null
          cost_usd?: number | null
          created_at?: string
          error?: string | null
          id?: string
          input_tokens?: number | null
          job_id?: string | null
          kind?: string | null
          latency_ms?: number | null
          model?: string | null
          ok?: boolean | null
          output_tokens?: number | null
          role?: string | null
          teacher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_calls_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "ai_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_calls_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_jobs: {
        Row: {
          attempts: number
          created_at: string
          error: string | null
          id: string
          kind: string
          locked_at: string | null
          paper_id: string | null
          payload: Json
          result: Json | null
          run_after: string
          script_id: string | null
          status: string
          teacher_id: string
          updated_at: string
        }
        Insert: {
          attempts?: number
          created_at?: string
          error?: string | null
          id?: string
          kind: string
          locked_at?: string | null
          paper_id?: string | null
          payload?: Json
          result?: Json | null
          run_after?: string
          script_id?: string | null
          status?: string
          teacher_id: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          created_at?: string
          error?: string | null
          id?: string
          kind?: string
          locked_at?: string | null
          paper_id?: string | null
          payload?: Json
          result?: Json | null
          run_after?: string
          script_id?: string | null
          status?: string
          teacher_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_jobs_paper_id_fkey"
            columns: ["paper_id"]
            isOneToOne: false
            referencedRelation: "papers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_jobs_script_id_fkey"
            columns: ["script_id"]
            isOneToOne: false
            referencedRelation: "scripts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_jobs_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      answer_crops: {
        Row: {
          created_at: string
          flags: string[]
          id: string
          image_path: string | null
          page_number: number | null
          question_id: string
          region_index: number | null
          script_id: string
          teacher_id: string
        }
        Insert: {
          created_at?: string
          flags?: string[]
          id?: string
          image_path?: string | null
          page_number?: number | null
          question_id: string
          region_index?: number | null
          script_id: string
          teacher_id: string
        }
        Update: {
          created_at?: string
          flags?: string[]
          id?: string
          image_path?: string | null
          page_number?: number | null
          question_id?: string
          region_index?: number | null
          script_id?: string
          teacher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "answer_crops_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "answer_crops_script_id_fkey"
            columns: ["script_id"]
            isOneToOne: false
            referencedRelation: "scripts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "answer_crops_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      answers: {
        Row: {
          agreement: string | null
          alt_transcription: string
          calc_check: string
          created_at: string
          exam_marks: number | null
          feedback: string
          feedback_selected: boolean
          feedback_level: string | null
          id: string
          keyword: string
          marks: number | null
          needs_review: boolean
          pilot_marks: number | null
          question_id: string
          reading_flags: string[]
          reading_status: string
          reason: string | null
          retry: string
          retry_answer: string
          review_reasons: string[]
          script_id: string
          teacher_id: string
          teacher_marks: number | null
          teacher_marks_read: number | null
          teacher_marks_seen: string
          teacher_marks_status: string | null
          transcription: string
          transcription_edited: boolean
          updated_at: string
          verdict: string | null
        }
        Insert: {
          agreement?: string | null
          alt_transcription?: string
          calc_check?: string
          created_at?: string
          exam_marks?: number | null
          feedback?: string
          feedback_selected?: boolean
          feedback_level?: string | null
          id?: string
          keyword?: string
          marks?: number | null
          needs_review?: boolean
          pilot_marks?: number | null
          question_id: string
          reading_flags?: string[]
          reading_status?: string
          reason?: string | null
          retry?: string
          retry_answer?: string
          review_reasons?: string[]
          script_id: string
          teacher_id: string
          teacher_marks?: number | null
          teacher_marks_read?: number | null
          teacher_marks_seen?: string
          teacher_marks_status?: string | null
          transcription?: string
          transcription_edited?: boolean
          updated_at?: string
          verdict?: string | null
        }
        Update: {
          agreement?: string | null
          alt_transcription?: string
          calc_check?: string
          created_at?: string
          exam_marks?: number | null
          feedback?: string
          feedback_selected?: boolean
          feedback_level?: string | null
          id?: string
          keyword?: string
          marks?: number | null
          needs_review?: boolean
          pilot_marks?: number | null
          question_id?: string
          reading_flags?: string[]
          reading_status?: string
          reason?: string | null
          retry?: string
          retry_answer?: string
          review_reasons?: string[]
          script_id?: string
          teacher_id?: string
          teacher_marks?: number | null
          teacher_marks_read?: number | null
          teacher_marks_seen?: string
          teacher_marks_status?: string | null
          transcription?: string
          transcription_edited?: boolean
          updated_at?: string
          verdict?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "answers_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "answers_script_id_fkey"
            columns: ["script_id"]
            isOneToOne: false
            referencedRelation: "scripts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "answers_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      assessments: {
        Row: {
          archived_at: string | null
          class_id: string
          created_at: string
          feedback_limit: number | null
          feedback_parts: string[]
          feedback_priority: string
          id: string
          inbox_code: string
          marked_by_teacher: boolean
          model_profile: string
          paper_id: string
          passes: string | null
          pilot_mode: boolean
          status: string
          teacher_id: string
          title: string | null
        }
        Insert: {
          archived_at?: string | null
          class_id: string
          created_at?: string
          feedback_limit?: number | null
          feedback_parts?: string[]
          feedback_priority?: string
          id?: string
          inbox_code?: string
          marked_by_teacher?: boolean
          model_profile?: string
          paper_id: string
          passes?: string | null
          pilot_mode?: boolean
          status?: string
          teacher_id: string
          title?: string | null
        }
        Update: {
          archived_at?: string | null
          class_id?: string
          created_at?: string
          feedback_limit?: number | null
          feedback_parts?: string[]
          feedback_priority?: string
          id?: string
          inbox_code?: string
          marked_by_teacher?: boolean
          model_profile?: string
          paper_id?: string
          passes?: string | null
          pilot_mode?: boolean
          status?: string
          teacher_id?: string
          title?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "assessments_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assessments_paper_id_fkey"
            columns: ["paper_id"]
            isOneToOne: false
            referencedRelation: "papers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assessments_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      batch_pages: {
        Row: {
          batch_id: string
          created_at: string
          flags: string[]
          id: string
          image_path: string | null
          kind: string | null
          page_index: number
          qr_payload: Json | null
          rotation: number
          student_id: string | null
          teacher_id: string
          template_page_number: number | null
          thumb_path: string | null
        }
        Insert: {
          batch_id: string
          created_at?: string
          flags?: string[]
          id?: string
          image_path?: string | null
          kind?: string | null
          page_index: number
          qr_payload?: Json | null
          rotation?: number
          student_id?: string | null
          teacher_id: string
          template_page_number?: number | null
          thumb_path?: string | null
        }
        Update: {
          batch_id?: string
          created_at?: string
          flags?: string[]
          id?: string
          image_path?: string | null
          kind?: string | null
          page_index?: number
          qr_payload?: Json | null
          rotation?: number
          student_id?: string | null
          teacher_id?: string
          template_page_number?: number | null
          thumb_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "batch_pages_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "batch_pages_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "batch_pages_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      batches: {
        Row: {
          assessment_id: string
          created_at: string
          error: string | null
          file_paths: string[]
          id: string
          page_count: number | null
          sender_email: string | null
          source: string | null
          status: string | null
          teacher_id: string
        }
        Insert: {
          assessment_id: string
          created_at?: string
          error?: string | null
          file_paths: string[]
          id?: string
          page_count?: number | null
          sender_email?: string | null
          source?: string | null
          status?: string | null
          teacher_id: string
        }
        Update: {
          assessment_id?: string
          created_at?: string
          error?: string | null
          file_paths?: string[]
          id?: string
          page_count?: number | null
          sender_email?: string | null
          source?: string | null
          status?: string | null
          teacher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "batches_assessment_id_fkey"
            columns: ["assessment_id"]
            isOneToOne: false
            referencedRelation: "assessments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "batches_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_orders: {
        Row: {
          amount_pence: number
          assessment_id: string | null
          created_at: string
          id: string
          paid_at: string | null
          pages: number
          paper_id: string | null
          setup_fee_pence: number
          status: string
          stripe_payment_intent: string | null
          stripe_session_id: string | null
          teacher_id: string
        }
        Insert: {
          amount_pence: number
          assessment_id?: string | null
          created_at?: string
          id?: string
          paid_at?: string | null
          pages: number
          paper_id?: string | null
          setup_fee_pence?: number
          status?: string
          stripe_payment_intent?: string | null
          stripe_session_id?: string | null
          teacher_id: string
        }
        Update: {
          amount_pence?: number
          assessment_id?: string | null
          created_at?: string
          id?: string
          paid_at?: string | null
          pages?: number
          paper_id?: string | null
          setup_fee_pence?: number
          status?: string
          stripe_payment_intent?: string | null
          stripe_session_id?: string | null
          teacher_id?: string
        }
        Relationships: []
      }
      billing_usage: {
        Row: {
          assessment_id: string
          created_at: string
          id: string
          kind: string
          pages: number
          script_id: string | null
          teacher_id: string
        }
        Insert: {
          assessment_id: string
          created_at?: string
          id?: string
          kind: string
          pages: number
          script_id?: string | null
          teacher_id: string
        }
        Update: {
          assessment_id?: string
          created_at?: string
          id?: string
          kind?: string
          pages?: number
          script_id?: string | null
          teacher_id?: string
        }
        Relationships: []
      }
      classes: {
        Row: {
          created_at: string
          id: string
          name: string
          reading_age: number | null
          rigour: string
          teacher_id: string
          year_group: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          reading_age?: number | null
          rigour?: string
          teacher_id: string
          year_group?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          reading_age?: number | null
          rigour?: string
          teacher_id?: string
          year_group?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "classes_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      examiner_reports: {
        Row: {
          assessment_id: string
          content: Json | null
          job_id: string | null
          scripts_count: number
          teacher_id: string
          updated_at: string
        }
        Insert: {
          assessment_id: string
          content?: Json | null
          job_id?: string | null
          scripts_count?: number
          teacher_id?: string
          updated_at?: string
        }
        Update: {
          assessment_id?: string
          content?: Json | null
          job_id?: string | null
          scripts_count?: number
          teacher_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      paper_pages: {
        Row: {
          created_at: string
          height: number | null
          id: string
          image_path: string | null
          page_number: number
          paper_id: string
          teacher_id: string
          width: number | null
        }
        Insert: {
          created_at?: string
          height?: number | null
          id?: string
          image_path?: string | null
          page_number: number
          paper_id: string
          teacher_id: string
          width?: number | null
        }
        Update: {
          created_at?: string
          height?: number | null
          id?: string
          image_path?: string | null
          page_number?: number
          paper_id?: string
          teacher_id?: string
          width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "paper_pages_paper_id_fkey"
            columns: ["paper_id"]
            isOneToOne: false
            referencedRelation: "papers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paper_pages_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      papers: {
        Row: {
          board: string | null
          created_at: string
          grade_boundaries: Json | null
          id: string
          key_stage: string | null
          layout_mode: string
          mark_scheme_pdf_path: string | null
          question_pdf_path: string | null
          reading_age: number | null
          stamp_corner: string
          stated_total: number | null
          status: string
          teacher_id: string
          tier: string | null
          title: string
          total_marks: number
        }
        Insert: {
          board?: string | null
          created_at?: string
          grade_boundaries?: Json | null
          id?: string
          key_stage?: string | null
          layout_mode?: string
          mark_scheme_pdf_path?: string | null
          question_pdf_path?: string | null
          reading_age?: number | null
          stamp_corner?: string
          stated_total?: number | null
          status?: string
          teacher_id: string
          tier?: string | null
          title: string
          total_marks?: number
        }
        Update: {
          board?: string | null
          created_at?: string
          grade_boundaries?: Json | null
          id?: string
          key_stage?: string | null
          layout_mode?: string
          mark_scheme_pdf_path?: string | null
          question_pdf_path?: string | null
          reading_age?: number | null
          stamp_corner?: string
          stated_total?: number | null
          status?: string
          teacher_id?: string
          tier?: string | null
          title?: string
          total_marks?: number
        }
        Relationships: [
          {
            foreignKeyName: "papers_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      passes: {
        Row: {
          answer_id: string
          created_at: string
          exam_marks: number | null
          id: string
          job_id: string | null
          marks: number | null
          model: string | null
          pass_type: string | null
          raw: Json | null
          reason: string | null
          role: string | null
          teacher_id: string
          transcription: string | null
          verdict: string | null
        }
        Insert: {
          answer_id: string
          created_at?: string
          exam_marks?: number | null
          id?: string
          job_id?: string | null
          marks?: number | null
          model?: string | null
          pass_type?: string | null
          raw?: Json | null
          reason?: string | null
          role?: string | null
          teacher_id: string
          transcription?: string | null
          verdict?: string | null
        }
        Update: {
          answer_id?: string
          created_at?: string
          exam_marks?: number | null
          id?: string
          job_id?: string | null
          marks?: number | null
          model?: string | null
          pass_type?: string | null
          raw?: Json | null
          reason?: string | null
          role?: string | null
          teacher_id?: string
          transcription?: string | null
          verdict?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "passes_answer_id_fkey"
            columns: ["answer_id"]
            isOneToOne: false
            referencedRelation: "answers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "passes_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "ai_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "passes_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      pilot_reports: {
        Row: {
          assessment_id: string
          created_at: string
          id: string
          stats: Json
          teacher_id: string
        }
        Insert: {
          assessment_id: string
          created_at?: string
          id?: string
          stats?: Json
          teacher_id?: string
        }
        Update: {
          assessment_id?: string
          created_at?: string
          id?: string
          stats?: Json
          teacher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pilot_reports_assessment_id_fkey"
            columns: ["assessment_id"]
            isOneToOne: false
            referencedRelation: "assessments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pilot_reports_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          allowed_sender_domains: string[]
          created_at: string
          default_board: string
          default_model_profile: string
          default_passes: string
          full_name: string | null
          id: string
          is_admin: boolean
          marking_style: string
          monthly_credit_limit: number | null
          read_names_with_ai: boolean
          retention_days: number
          school_name: string | null
        }
        Insert: {
          allowed_sender_domains?: string[]
          created_at?: string
          default_board?: string
          default_model_profile?: string
          default_passes?: string
          full_name?: string | null
          id: string
          is_admin?: boolean
          marking_style?: string
          monthly_credit_limit?: number | null
          read_names_with_ai?: boolean
          retention_days?: number
          school_name?: string | null
        }
        Update: {
          allowed_sender_domains?: string[]
          created_at?: string
          default_board?: string
          default_model_profile?: string
          default_passes?: string
          full_name?: string | null
          id?: string
          is_admin?: boolean
          marking_style?: string
          monthly_credit_limit?: number | null
          read_names_with_ai?: boolean
          retention_days?: number
          school_name?: string | null
        }
        Relationships: []
      }
      question_regions: {
        Row: {
          created_at: string
          h: number
          id: string
          page_number: number
          question_id: string
          source: string | null
          teacher_id: string
          w: number
          x: number
          y: number
        }
        Insert: {
          created_at?: string
          h: number
          id?: string
          page_number: number
          question_id: string
          source?: string | null
          teacher_id: string
          w: number
          x: number
          y: number
        }
        Update: {
          created_at?: string
          h?: number
          id?: string
          page_number?: number
          question_id?: string
          source?: string | null
          teacher_id?: string
          w?: number
          x?: number
          y?: number
        }
        Relationships: [
          {
            foreignKeyName: "question_regions_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_regions_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      questions: {
        Row: {
          breakdown: Json | null
          created_at: string
          id: string
          mark_scheme: string
          max_marks: number
          number: string
          order_index: number
          page_number: number | null
          paper_id: string
          question_text: string
          teacher_id: string
          topic: string | null
          type: string | null
        }
        Insert: {
          breakdown?: Json | null
          created_at?: string
          id?: string
          mark_scheme?: string
          max_marks: number
          number: string
          order_index: number
          page_number?: number | null
          paper_id: string
          question_text?: string
          teacher_id: string
          topic?: string | null
          type?: string | null
        }
        Update: {
          breakdown?: Json | null
          created_at?: string
          id?: string
          mark_scheme?: string
          max_marks?: number
          number?: string
          order_index?: number
          page_number?: number | null
          paper_id?: string
          question_text?: string
          teacher_id?: string
          topic?: string | null
          type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "questions_paper_id_fkey"
            columns: ["paper_id"]
            isOneToOne: false
            referencedRelation: "papers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "questions_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      scheme_guidance: {
        Row: {
          accept: string[]
          approved: boolean
          approved_at: string | null
          concept: string
          created_at: string
          keywords: string[]
          question_id: string
          reject: string[]
          teacher_id: string
          updated_at: string
        }
        Insert: {
          accept?: string[]
          approved?: boolean
          approved_at?: string | null
          concept?: string
          created_at?: string
          keywords?: string[]
          question_id: string
          reject?: string[]
          teacher_id: string
          updated_at?: string
        }
        Update: {
          accept?: string[]
          approved?: boolean
          approved_at?: string | null
          concept?: string
          created_at?: string
          keywords?: string[]
          question_id?: string
          reject?: string[]
          teacher_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "scheme_guidance_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: true
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scheme_guidance_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      script_feedback: {
        Row: {
          created_at: string
          ebi: string
          script_id: string
          teacher_id: string
          www: string
        }
        Insert: {
          created_at?: string
          ebi?: string
          script_id: string
          teacher_id: string
          www?: string
        }
        Update: {
          created_at?: string
          ebi?: string
          script_id?: string
          teacher_id?: string
          www?: string
        }
        Relationships: [
          {
            foreignKeyName: "script_feedback_script_id_fkey"
            columns: ["script_id"]
            isOneToOne: true
            referencedRelation: "scripts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "script_feedback_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      script_pages: {
        Row: {
          batch_page_id: string | null
          created_at: string
          id: string
          image_path: string | null
          script_id: string
          teacher_id: string
          template_page_number: number | null
          thumb_path: string | null
        }
        Insert: {
          batch_page_id?: string | null
          created_at?: string
          id?: string
          image_path?: string | null
          script_id: string
          teacher_id: string
          template_page_number?: number | null
          thumb_path?: string | null
        }
        Update: {
          batch_page_id?: string | null
          created_at?: string
          id?: string
          image_path?: string | null
          script_id?: string
          teacher_id?: string
          template_page_number?: number | null
          thumb_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "script_pages_batch_page_id_fkey"
            columns: ["batch_page_id"]
            isOneToOne: false
            referencedRelation: "batch_pages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "script_pages_script_id_fkey"
            columns: ["script_id"]
            isOneToOne: false
            referencedRelation: "scripts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "script_pages_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      scripts: {
        Row: {
          ai_requests: number
          assessment_id: string
          billed_at: string | null
          created_at: string
          error: string | null
          exam_total: number | null
          id: string
          marking_mode: string
          model_profile: string
          needs_review_count: number
          reviewed_at: string | null
          run_started_at: string
          source: string
          status: string | null
          student_id: string | null
          teacher_id: string
          total_marks: number | null
        }
        Insert: {
          ai_requests?: number
          assessment_id: string
          billed_at?: string | null
          created_at?: string
          error?: string | null
          exam_total?: number | null
          id?: string
          marking_mode?: string
          model_profile?: string
          needs_review_count?: number
          reviewed_at?: string | null
          run_started_at?: string
          source?: string
          status?: string | null
          student_id?: string | null
          teacher_id: string
          total_marks?: number | null
        }
        Update: {
          ai_requests?: number
          assessment_id?: string
          billed_at?: string | null
          created_at?: string
          error?: string | null
          exam_total?: number | null
          id?: string
          marking_mode?: string
          model_profile?: string
          needs_review_count?: number
          reviewed_at?: string | null
          run_started_at?: string
          source?: string
          status?: string | null
          student_id?: string | null
          teacher_id?: string
          total_marks?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "scripts_assessment_id_fkey"
            columns: ["assessment_id"]
            isOneToOne: false
            referencedRelation: "assessments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scripts_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scripts_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      storage_purge: {
        Row: {
          bucket: string
          created_at: string
          id: number
          path: string
        }
        Insert: {
          bucket: string
          created_at?: string
          id?: number
          path: string
        }
        Update: {
          bucket?: string
          created_at?: string
          id?: number
          path?: string
        }
        Relationships: []
      }
      students: {
        Row: {
          candidate_number: string | null
          class_id: string
          created_at: string
          first_name: string
          id: string
          last_name: string
          reading_age: number | null
          teacher_id: string
        }
        Insert: {
          candidate_number?: string | null
          class_id: string
          created_at?: string
          first_name: string
          id?: string
          last_name: string
          reading_age?: number | null
          teacher_id: string
        }
        Update: {
          candidate_number?: string | null
          class_id?: string
          created_at?: string
          first_name?: string
          id?: string
          last_name?: string
          reading_age?: number | null
          teacher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "students_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "students_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      system_state: {
        Row: {
          key: string
          updated_at: string
          value: Json
        }
        Insert: {
          key: string
          updated_at?: string
          value?: Json
        }
        Update: {
          key?: string
          updated_at?: string
          value?: Json
        }
        Relationships: []
      }
      teacher_marking_examples: {
        Row: {
          answer_id: string | null
          correct_marks: number
          created_at: string
          id: string
          max_marks: number
          read_marks: number | null
          seen: string
          teacher_id: string
        }
        Insert: {
          answer_id?: string | null
          correct_marks: number
          created_at?: string
          id?: string
          max_marks: number
          read_marks?: number | null
          seen: string
          teacher_id?: string
        }
        Update: {
          answer_id?: string | null
          correct_marks?: number
          created_at?: string
          id?: string
          max_marks?: number
          read_marks?: number | null
          seen?: string
          teacher_id?: string
        }
        Relationships: []
      }
      typed_links: {
        Row: {
          assessment_id: string
          created_at: string
          draft: Json
          id: string
          opened_at: string | null
          script_id: string | null
          student_id: string
          submitted_at: string | null
          submitted_via: string | null
          teacher_id: string
          token: string
          updated_at: string
        }
        Insert: {
          assessment_id: string
          created_at?: string
          draft?: Json
          id?: string
          opened_at?: string | null
          script_id?: string | null
          student_id: string
          submitted_at?: string | null
          submitted_via?: string | null
          teacher_id?: string
          token: string
          updated_at?: string
        }
        Update: {
          assessment_id?: string
          created_at?: string
          draft?: Json
          id?: string
          opened_at?: string | null
          script_id?: string | null
          student_id?: string
          submitted_at?: string | null
          submitted_via?: string | null
          teacher_id?: string
          token?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "typed_links_assessment_id_fkey"
            columns: ["assessment_id"]
            isOneToOne: false
            referencedRelation: "assessments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "typed_links_script_id_fkey"
            columns: ["script_id"]
            isOneToOne: false
            referencedRelation: "scripts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "typed_links_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      worker_runs: {
        Row: {
          caller_timeout_ms: number | null
          chained: boolean
          depth: number
          ended_at: string | null
          finished_before_caller_timeout: boolean | null
          id: string
          outcome: string
          processed: number
          started_at: string
          teacher_id: string | null
        }
        Insert: {
          caller_timeout_ms?: number | null
          chained?: boolean
          depth?: number
          ended_at?: string | null
          finished_before_caller_timeout?: boolean | null
          id?: string
          outcome?: string
          processed?: number
          started_at?: string
          teacher_id?: string | null
        }
        Update: {
          caller_timeout_ms?: number | null
          chained?: boolean
          depth?: number
          ended_at?: string | null
          finished_before_caller_timeout?: boolean | null
          id?: string
          outcome?: string
          processed?: number
          started_at?: string
          teacher_id?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      billing_job_spend: {
        Args: { p_job: string }
        Returns: { assessment_id: string; paid_pence: number; spent_usd: number }[]
      }
      acquire_worker_lease: { Args: { p_seconds: number }; Returns: string }
      chain_worker: {
        Args: { p_depth: number; p_secret: string; p_url: string }
        Returns: undefined
      }
      claim_jobs: {
        Args: { p_limit: number }
        Returns: {
          attempts: number
          created_at: string
          error: string | null
          id: string
          kind: string
          locked_at: string | null
          paper_id: string | null
          payload: Json
          result: Json | null
          run_after: string
          script_id: string | null
          status: string
          teacher_id: string
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "ai_jobs"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      count_ready_jobs: { Args: never; Returns: number }
      gen_inbox_code: { Args: never; Returns: string }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      release_worker_lease:
        | { Args: never; Returns: undefined }
        | { Args: { p_token: string }; Returns: undefined }
      save_expanded_scheme: {
        Args: { p_job_id: string; p_rows: Json }
        Returns: boolean
      }
      teacher_month_credits: {
        Args: { p_month: string; p_teacher: string }
        Returns: number
      }
      try_worker_lease: { Args: { p_seconds: number }; Returns: boolean }
    }
    Enums: {
      app_role: "admin"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin"],
    },
  },
} as const
