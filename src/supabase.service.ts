import { Injectable, OnModuleInit } from '@nestjs/common';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

@Injectable()
export class SupabaseService implements OnModuleInit {
  private supabase: SupabaseClient;

  onModuleInit() {
    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !supabaseServiceKey) {
      console.warn('⚠️ Supabase environment variables are missing in backend/.env');
      return;
    }

    // Initialize with Service Role Key for "Secret Admin" access (bypasses RLS)
    this.supabase = createClient(supabaseUrl, supabaseServiceKey);
    console.log('✅ Supabase Secret Admin client initialized');
  }

  getClient(): SupabaseClient {
    return this.supabase;
  }
}
