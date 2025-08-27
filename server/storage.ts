import { type User, type InsertUser, type Post, type InsertPost, type Category, type InsertCategory, type Comment, type InsertComment, type PostLike, type InsertPostLike, type PostWithAuthorAndCategory, type PostWithComments } from "@shared/schema";
import { randomUUID } from "crypto";

export interface IStorage {
  // User methods
  getUser(id: string): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;

  // Category methods
  getCategories(): Promise<Category[]>;
  getCategory(id: string): Promise<Category | undefined>;
  createCategory(category: InsertCategory): Promise<Category>;

  // Post methods
  getPosts(limit?: number, offset?: number, categoryId?: string): Promise<PostWithAuthorAndCategory[]>;
  getPost(id: string): Promise<PostWithComments | undefined>;
  getPostBySlug(slug: string): Promise<PostWithComments | undefined>;
  createPost(post: InsertPost): Promise<Post>;
  updatePost(id: string, post: Partial<InsertPost>): Promise<Post | undefined>;
  deletePost(id: string): Promise<boolean>;
  searchPosts(query: string): Promise<PostWithAuthorAndCategory[]>;
  getFeaturedPosts(limit?: number): Promise<PostWithAuthorAndCategory[]>;

  // Comment methods
  getCommentsByPost(postId: string): Promise<(Comment & { author: User })[]>;
  createComment(comment: InsertComment): Promise<Comment>;
  deleteComment(id: string): Promise<boolean>;

  // Like methods
  isPostLiked(userId: string, postId: string): Promise<boolean>;
  togglePostLike(userId: string, postId: string): Promise<boolean>;
  getPostLikes(postId: string): Promise<number>;
}

export class MemStorage implements IStorage {
  private users: Map<string, User>;
  private categories: Map<string, Category>;
  private posts: Map<string, Post>;
  private comments: Map<string, Comment>;
  private postLikes: Map<string, PostLike>;

  constructor() {
    this.users = new Map();
    this.categories = new Map();
    this.posts = new Map();
    this.comments = new Map();
    this.postLikes = new Map();

    // Initialize with default categories
    this.initializeCategories();
  }

  private initializeCategories() {
    const defaultCategories: InsertCategory[] = [
      { name: "Adventure", slug: "adventure", color: "nature-green" },
      { name: "Culture", slug: "culture", color: "travel-blue" },
      { name: "Food", slug: "food", color: "sunset-orange" },
      { name: "Photography", slug: "photography", color: "purple-500" },
    ];

    defaultCategories.forEach(async (cat) => {
      await this.createCategory(cat);
    });
  }

  // User methods
  async getUser(id: string): Promise<User | undefined> {
    return this.users.get(id);
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    return Array.from(this.users.values()).find(user => user.username === username);
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    return Array.from(this.users.values()).find(user => user.email === email);
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const id = randomUUID();
    const user: User = { 
      ...insertUser, 
      id, 
      createdAt: new Date() 
    };
    this.users.set(id, user);
    return user;
  }

  // Category methods
  async getCategories(): Promise<Category[]> {
    return Array.from(this.categories.values());
  }

  async getCategory(id: string): Promise<Category | undefined> {
    return this.categories.get(id);
  }

  async createCategory(insertCategory: InsertCategory): Promise<Category> {
    const id = randomUUID();
    const category: Category = { ...insertCategory, id };
    this.categories.set(id, category);
    return category;
  }

  // Post methods
  async getPosts(limit = 10, offset = 0, categoryId?: string): Promise<PostWithAuthorAndCategory[]> {
    let posts = Array.from(this.posts.values())
      .filter(post => post.isPublished)
      .sort((a, b) => new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime());

    if (categoryId) {
      posts = posts.filter(post => post.categoryId === categoryId);
    }

    return posts
      .slice(offset, offset + limit)
      .map(post => this.enrichPostWithAuthorAndCategory(post))
      .filter(Boolean) as PostWithAuthorAndCategory[];
  }

  async getPost(id: string): Promise<PostWithComments | undefined> {
    const post = this.posts.get(id);
    if (!post) return undefined;

    const enriched = this.enrichPostWithAuthorAndCategory(post);
    if (!enriched) return undefined;

    const comments = await this.getCommentsByPost(id);
    return { ...enriched, comments };
  }

  async getPostBySlug(slug: string): Promise<PostWithComments | undefined> {
    const post = Array.from(this.posts.values()).find(p => p.slug === slug);
    if (!post) return undefined;
    return this.getPost(post.id);
  }

  async createPost(insertPost: InsertPost): Promise<Post> {
    const id = randomUUID();
    const slug = this.generateSlug(insertPost.title);
    const readTime = this.calculateReadTime(insertPost.content);
    
    const post: Post = {
      ...insertPost,
      id,
      slug,
      readTime,
      likes: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    
    this.posts.set(id, post);
    return post;
  }

  async updatePost(id: string, updateData: Partial<InsertPost>): Promise<Post | undefined> {
    const post = this.posts.get(id);
    if (!post) return undefined;

    const updatedPost: Post = {
      ...post,
      ...updateData,
      updatedAt: new Date(),
    };

    if (updateData.title) {
      updatedPost.slug = this.generateSlug(updateData.title);
    }

    if (updateData.content) {
      updatedPost.readTime = this.calculateReadTime(updateData.content);
    }

    this.posts.set(id, updatedPost);
    return updatedPost;
  }

  async deletePost(id: string): Promise<boolean> {
    return this.posts.delete(id);
  }

  async searchPosts(query: string): Promise<PostWithAuthorAndCategory[]> {
    const searchTerm = query.toLowerCase();
    const posts = Array.from(this.posts.values())
      .filter(post => 
        post.isPublished && 
        (post.title.toLowerCase().includes(searchTerm) || 
         post.content.toLowerCase().includes(searchTerm) ||
         post.excerpt.toLowerCase().includes(searchTerm))
      )
      .sort((a, b) => new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime());

    return posts
      .map(post => this.enrichPostWithAuthorAndCategory(post))
      .filter(Boolean) as PostWithAuthorAndCategory[];
  }

  async getFeaturedPosts(limit = 6): Promise<PostWithAuthorAndCategory[]> {
    const posts = Array.from(this.posts.values())
      .filter(post => post.isPublished)
      .sort((a, b) => b.likes - a.likes)
      .slice(0, limit);

    return posts
      .map(post => this.enrichPostWithAuthorAndCategory(post))
      .filter(Boolean) as PostWithAuthorAndCategory[];
  }

  // Comment methods
  async getCommentsByPost(postId: string): Promise<(Comment & { author: User })[]> {
    const comments = Array.from(this.comments.values())
      .filter(comment => comment.postId === postId)
      .sort((a, b) => new Date(a.createdAt!).getTime() - new Date(b.createdAt!).getTime());

    return comments.map(comment => {
      const author = this.users.get(comment.authorId);
      return author ? { ...comment, author } : null;
    }).filter(Boolean) as (Comment & { author: User })[];
  }

  async createComment(insertComment: InsertComment): Promise<Comment> {
    const id = randomUUID();
    const comment: Comment = {
      ...insertComment,
      id,
      createdAt: new Date(),
    };
    this.comments.set(id, comment);
    return comment;
  }

  async deleteComment(id: string): Promise<boolean> {
    return this.comments.delete(id);
  }

  // Like methods
  async isPostLiked(userId: string, postId: string): Promise<boolean> {
    return Array.from(this.postLikes.values())
      .some(like => like.userId === userId && like.postId === postId);
  }

  async togglePostLike(userId: string, postId: string): Promise<boolean> {
    const existingLike = Array.from(this.postLikes.values())
      .find(like => like.userId === userId && like.postId === postId);

    if (existingLike) {
      this.postLikes.delete(existingLike.id);
      const post = this.posts.get(postId);
      if (post) {
        post.likes = Math.max(0, post.likes - 1);
        this.posts.set(postId, post);
      }
      return false;
    } else {
      const id = randomUUID();
      const like: PostLike = {
        id,
        userId,
        postId,
        createdAt: new Date(),
      };
      this.postLikes.set(id, like);
      const post = this.posts.get(postId);
      if (post) {
        post.likes += 1;
        this.posts.set(postId, post);
      }
      return true;
    }
  }

  async getPostLikes(postId: string): Promise<number> {
    return Array.from(this.postLikes.values())
      .filter(like => like.postId === postId)
      .length;
  }

  // Helper methods
  private enrichPostWithAuthorAndCategory(post: Post): PostWithAuthorAndCategory | undefined {
    const author = this.users.get(post.authorId);
    const category = this.categories.get(post.categoryId);
    
    if (!author || !category) return undefined;
    
    return { ...post, author, category };
  }

  private generateSlug(title: string): string {
    return title
      .toLowerCase()
      .replace(/[^a-z0-9 -]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .trim('-');
  }

  private calculateReadTime(content: string): number {
    const wordsPerMinute = 200;
    const wordCount = content.split(/\s+/).length;
    return Math.ceil(wordCount / wordsPerMinute);
  }
}

export const storage = new MemStorage();
