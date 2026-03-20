import { Controller, Get, Post, Body, UseInterceptors, UploadedFile, BadRequestException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import * as nodemailer from 'nodemailer';
import { SupabaseService } from './supabase.service';
import { containsBadWords } from './utils/profanity-filter';

@Controller('anniversary')
export class AnniversaryController {
  constructor(private readonly supabaseService: SupabaseService) {}

  @Get('health')
  async checkHealth() {
    const client = this.supabaseService.getClient();
    if (!client) {
      return { status: 'error', message: 'Supabase client not initialized' };
    }

    try {
      // Small query to test connection
      const { data, error } = await client.from('_test_connection').select('*').limit(1);
      
      // We expect an error if the table doesn't exist, but it confirms connection
      if (error && error.code !== 'PGRST116' && error.code !== '42P01') {
         return { status: 'error', message: 'Supabase connection failed', error: error.message };
      }

      return { 
        status: 'ok', 
        message: 'Supabase Admin Connection (Secret Key) is working!',
        url: process.env.SUPABASE_URL
      };
    } catch (e) {
      return { status: 'error', message: 'Unexpected error', error: e.message };
    }
  }

  @Get()
  getAnniversaryInfo() {
    const celebrationDate = new Date(2026, 2, 20);
    const now = new Date();
    const difference = celebrationDate.getTime() - now.getTime();
    
    // If anniversary is past, show 0 remaining
    const daysRemaining = Math.max(0, Math.ceil(difference / (1000 * 60 * 60 * 24)));
    
    return {
      message: "Happy Anniversary, my love! I wanted to make something special for you to show how much you mean to me. You are my best friend, my partner, and my everything.",
      daysRemaining: daysRemaining
    };
  }

  @Post('send-email')
  async sendAnniversaryEmail() {
    // Note: You would typically use an App Password here if using Gmail
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: 'risingtechinnovations@gmail.com', // Sender email
        pass: 'diana152023' // The USER needs to replace this with a real App Password
      }
    });

    const mailOptions = {
      from: 'risingtechinnovations@gmail.com',
      to: 'ajohndarcy@gmail.com', // For testing
      subject: 'Happy Anniversary! ❤️ (Test Email)',
      html: `
        <div style="font-family: Arial, sans-serif; padding: 20px; text-align: center;">
          <h1 style="color: #ff4b2b;">Happy Anniversary, My Love!</h1>
          <p style="font-size: 1.1rem; color: #444;">I've created something special just for us. Here is the link to our anniversary website:</p>
          <a href="http://localhost:5173" style="display: inline-block; padding: 12px 25px; background: #ff4b2b; color: white; text-decoration: none; border-radius: 50px; margin-top: 15px;">Open Our Surprise 🎁</a>
          <p style="margin-top: 25px; font-style: italic; color: #888;">This is a test email triggered by your anniversary website.</p>
        </div>
      `
    };

    try {
      console.log('Attempting to send anniversary email...');
      await transporter.sendMail(mailOptions);
      console.log('✅ Anniversary emails sent successfully!');
      return { success: true, message: 'Anniversary emails sent!' };
    } catch (error) {
      console.error('❌ Failed to send emails:', error.message);
      return { success: false, message: 'Failed to send emails', error: error.message };
    }
  }

  @Get('photos')
  async getPhotos() {
    const client = this.supabaseService.getClient();
    const { data, error } = await client
      .from('photos')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      return { success: false, error: error.message };
    }
    return { success: true, data };
  }

  @Post('photos')
  async addPhoto(@Body() body: { url: string }) {
    const client = this.supabaseService.getClient();
    const { data, error } = await client
      .from('photos')
      .insert([{ url: body.url }]);

    if (error) {
      return { success: false, error: error.message };
    }
    return { success: true, data };
  }

  @Post('upload')
  @UseInterceptors(FileInterceptor('file'))
  async uploadPhoto(@UploadedFile() file: any) {
    const client = this.supabaseService.getClient();
    if (!client) return { success: false, error: 'Database not initialized' };

    try {
      // 1. Upload to Storage using Admin Key
      const fileExt = file.originalname.split('.').pop();
      const fileName = `${Date.now()}.${fileExt}`;
      const filePath = `memories/${fileName}`;

      const { data: uploadData, error: uploadError } = await client.storage
        .from('anniversary')
        .upload(filePath, file.buffer, {
          contentType: file.mimetype,
          cacheControl: '3600',
          upsert: false
        });

      if (uploadError) throw uploadError;

      // 2. Get Public URL
      const { data: { publicUrl } } = client.storage
        .from('anniversary')
        .getPublicUrl(filePath);

      // 3. Save to Database
      const { error: dbError } = await client
        .from('photos')
        .insert([{ url: publicUrl }]);

      if (dbError) throw dbError;

      return { success: true, url: publicUrl };
    } catch (e) {
      console.error('Upload error:', e.message);
      return { success: false, error: e.message };
    }
  }

  @Get('comments')
  async getComments() {
    const client = this.supabaseService.getClient();
    const { data, error } = await client
      .from('comments')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      return { success: false, error: error.message };
    }
    return { success: true, data };
  }

  @Post('comments')
  async addComment(@Body() body: { nickname: string; comment: string }) {
    if (!body.nickname || !body.comment) {
      throw new BadRequestException('Nickname and comment are required');
    }

    if (containsBadWords(body.nickname) || containsBadWords(body.comment)) {
      throw new BadRequestException('Please be kind! Your nickname or comment contains inappropriate words.');
    }

    const client = this.supabaseService.getClient();
    const { data, error } = await client
      .from('comments')
      .insert([{ 
        nickname: body.nickname, 
        comment: body.comment 
      }]);

    if (error) {
      return { success: false, error: error.message };
    }
    return { success: true, data };
  }
}

