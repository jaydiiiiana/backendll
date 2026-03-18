import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AnniversaryController } from './anniversary.controller';
import { SupabaseService } from './supabase.service';

@Module({
  imports: [],
  controllers: [AppController, AnniversaryController],
  providers: [AppService, SupabaseService],
})
export class AppModule {}
