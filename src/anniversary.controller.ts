import { Controller, Get, Post, Put, Delete, Param, Body, UseInterceptors, UploadedFile, BadRequestException } from '@nestjs/common';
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
      const { data: testData, error: testError } = await client.from('_test_connection').select('*').limit(1);
      const { data: storyData, error: storyError } = await client.from('stories').select('*').limit(1);
      
      return { 
        status: 'ok', 
        message: 'Supabase Admin Connection (Secret Key) is working!',
        url: process.env.SUPABASE_URL,
        tables: {
          test: testError ? testError.message : 'found',
          stories: storyError ? storyError.message : 'found'
        }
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
      .select('id, created_at, reactions, url:image_url') // Map image_url to url for frontend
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
      .insert([{ image_url: body.url }]);
    if (error) {
      return { success: false, error: error.message };
    }
    return { success: true, data };
  }

  @Post('upload')
  @UseInterceptors(FileInterceptor('file'))
  async uploadPhoto(@UploadedFile() file: any) {
    const client = this.supabaseService.getClient();
    if (!client) return { success: false, error: 'Database/Supabase not initialized. Check your environment variables.' };

    if (!file) {
      return { success: false, error: 'No file uploaded. Ensure the field name is "file".' };
    }

    try {
      // 1. Upload to Storage using Admin Key
      const fileExt = file.originalname.split('.').pop() || 'png';
      const fileName = `${Date.now()}.${fileExt}`;
      const filePath = `memories/${fileName}`;

      console.log(`Uploading file ${fileName} to bucket 'anniversary'...`);

      const { data: uploadData, error: uploadError } = await client.storage
        .from('anniversary')
        .upload(filePath, file.buffer, {
          contentType: file.mimetype,
          cacheControl: '3600',
          upsert: false
        });

      if (uploadError) {
        console.error('Supabase Storage Error:', uploadError);
        throw new Error(`Storage error: ${uploadError.message}. Make sure bucket "anniversary" exists and is public.`);
      }

      // 2. Get Public URL
      const { data: { publicUrl } } = client.storage
        .from('anniversary')
        .getPublicUrl(filePath);

      console.log('Got Public URL:', publicUrl);

      // 3. Save to Database
      const { error: dbError } = await client
        .from('photos')
        .insert([{ image_url: publicUrl, reactions: {} }]);

      if (dbError) {
        console.error('Supabase DB Error:', dbError);
        throw new Error(`Database error: ${dbError.message}. Make sure table "photos" exists.`);
      }

      return { success: true, url: publicUrl };
    } catch (e) {
      console.error('Upload error details:', e);
      return { success: false, error: e.message };
    }
  }

  @Post('photos/react')
  async addPhotoReaction(@Body() body: { photo_id: string; emoji: string; nickname: string }) {
    if (!body.photo_id || !body.emoji || !body.nickname) {
      throw new BadRequestException('Photo ID, emoji, and nickname are required');
    }

    const client = this.supabaseService.getClient();
    
    // First, try to find by image_url (safe for both static and uploaded photos)
    let photoRecord: any = null;
    
    // Always check by image_url first since it's the most reliable unique key we have across sets
    const { data } = await client
      .from('photos')
      .select('*')
      .eq('image_url', body.photo_id)
      .single();
    
    photoRecord = data;

    // If not found, it might be a new static photo or a specific ID
    if (!photoRecord) {
      // If it looks like a URL/path, create it!
      const isPath = body.photo_id.includes('/') || body.photo_id.includes('.');
      if (isPath) {
        const { data: newData, error: insertError } = await client
          .from('photos')
          .insert([{ image_url: body.photo_id, reactions: {} }])
          .select()
          .single();
        
        if (!insertError) photoRecord = newData;
      } else {
        // Try numerical ID lookup if it's just a number
        const { data: dataById } = await client
          .from('photos')
          .select('*')
          .eq('id', body.photo_id)
          .single();
        photoRecord = dataById;
      }
    }

    if (!photoRecord) {
      return { success: false, error: 'Photo not found and could not be initialized' };
    }

    const currentReactions = photoRecord.reactions || {};
    const reactionList = currentReactions[body.emoji] || [];
    const index = reactionList.indexOf(body.nickname);
    
    if (index > -1) {
      reactionList.splice(index, 1);
    } else {
      reactionList.push(body.nickname);
    }
    
    const updatedReactions = { ...currentReactions, [body.emoji]: reactionList };
    
    const { data: updateData, error: updateError } = await client
      .from('photos')
      .update({ reactions: updatedReactions })
      .eq('id', photoRecord.id);

    if (updateError) {
      return { success: false, error: updateError.message };
    }
    return { success: true, data: updateData };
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
  async addComment(@Body() body: { nickname: string; comment: string; parent_id?: string }) {
    if (!body.nickname || !body.comment) {
      throw new BadRequestException('Nickname and comment are required');
    }

    if (containsBadWords(body.nickname) || containsBadWords(body.comment)) {
      throw new BadRequestException('Please be kind! Your nickname or comment contains inappropriate words.');
    }

    if (body.comment.trim().length === 0) {
      throw new BadRequestException('Comment cannot be empty! ❤️');
    }

    const client = this.supabaseService.getClient();
    const { data, error } = await client
      .from('comments')
      .insert([{ 
        nickname: body.nickname, 
        comment: body.comment,
        parent_id: body.parent_id || null
      }]);

    if (error) {
      return { success: false, error: error.message };
    }
    return { success: true, data };
  }

  @Post('comments/react')
  async addReaction(@Body() body: { comment_id: string; emoji: string; nickname: string }) {
    if (!body.comment_id || !body.emoji || !body.nickname) {
      throw new BadRequestException('Comment ID, emoji, and nickname are required');
    }

    const client = this.supabaseService.getClient();
    
    // First, check if the comment exists
    const { data: comments, error: fetchError } = await client
      .from('comments')
      .select('reactions')
      .eq('id', body.comment_id)
      .single();

    if (fetchError || !comments) {
      return { success: false, error: 'Comment not found' };
    }

    const currentReactions = comments.reactions || {};
    // { "❤️": ["nick1", "nick2"], "😂": ["nick3"] }
    
    const reactionList = currentReactions[body.emoji] || [];
    const index = reactionList.indexOf(body.nickname);
    
    if (index > -1) {
      // Remove reaction if already exists (toggle)
      reactionList.splice(index, 1);
    } else {
      // Add reaction
      reactionList.push(body.nickname);
    }
    
    const updatedReactions = { ...currentReactions, [body.emoji]: reactionList };
    
    const { data, error } = await client
      .from('comments')
      .update({ reactions: updatedReactions })
      .eq('id', body.comment_id);

    if (error) {
      return { success: false, error: error.message };
    }
    return { success: true, data };
  }

  @Post('upload-asset')
  @UseInterceptors(FileInterceptor('file'))
  async uploadAsset(@UploadedFile() file: any) {
    const client = this.supabaseService.getClient();
    if (!client || !file) return { success: false, error: 'Initialization error' };
    try {
      const fileExt = file.originalname.split('.').pop() || 'png';
      const fileName = `${Date.now()}.${fileExt}`;
      const filePath = `assets/${fileName}`;
      const { data: uploadData, error: uploadError } = await client.storage
        .from('anniversary')
        .upload(filePath, file.buffer, { contentType: file.mimetype, cacheControl: '3600', upsert: false });
      if (uploadError) throw new Error(uploadError.message);
      const { data: { publicUrl } } = client.storage.from('anniversary').getPublicUrl(filePath);
      return { success: true, url: publicUrl };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  @Get('stories')
  async getStories() {
    const client = this.supabaseService.getClient();
    const { data, error } = await client.from('stories').select('*').order('created_at', { ascending: true });
    if (error) return { success: false, error: error.message };
    return { success: true, data };
  }

  @Post('stories')
  async addStory(@Body() body: { title: string; letter: string; image_url: string; color?: string }) {
    if (!body.title || !body.letter) throw new BadRequestException('Title and Letter are required');
    const client = this.supabaseService.getClient();
    const { data: insertData, error: insertError } = await client
      .from('stories')
      .insert([{ year_title: body.title, letter_content: body.letter, image_url: body.image_url, color_class: body.color || 'card-pink' }]);
    if (insertError) return { success: false, error: insertError.message };
    return { success: true, data: insertData };
  }

  @Put('stories/:id')
  async updateStory(@Param('id') id: string, @Body() body: { title: string; letter: string; image_url: string; color?: string }) {
    const client = this.supabaseService.getClient();
    const { data: updateData, error: updateError } = await client
      .from('stories')
      .update({ year_title: body.title, letter_content: body.letter, image_url: body.image_url, color_class: body.color })
      .eq('id', id);
    if (updateError) return { success: false, error: updateError.message };
    return { success: true, data: updateData };
  }

  @Delete('stories/:id')
  async deleteStory(@Param('id') id: string) {
    const client = this.supabaseService.getClient();
    const { data: deleteData, error: deleteError } = await client.from('stories').delete().eq('id', id);
    if (deleteError) return { success: false, error: deleteError.message };
    return { success: true, data: deleteData };
  }
}


