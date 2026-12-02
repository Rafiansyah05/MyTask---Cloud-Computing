import fs from "fs";
import path from "path";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { Course, Task, Subtask } from "@/types";

export type Database = {
  courses: Course[];
  tasks: Task[];
  subtasks: Subtask[];
};

export interface DataStorage {
  load(): Promise<Database | null>;
  save(database: Database): Promise<void>;
}

const DATA_FILE_NAME = "mytask.json";

function isDatabase(value: unknown): value is Database {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return Array.isArray(candidate.courses) && Array.isArray(candidate.tasks) && Array.isArray(candidate.subtasks);
}

function parseDatabase(raw: string, source: string): Database {
  const parsed: unknown = JSON.parse(raw);
  if (!isDatabase(parsed)) {
    throw new Error(`Format data tidak valid: ${source}`);
  }
  return parsed;
}

function hasS3Status(error: unknown, name: string, status: number): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return candidate.name === name || candidate.$metadata?.httpStatusCode === status;
}

export class FileStorage implements DataStorage {
  private readonly directory: string;
  private readonly file: string;
  private cached: Database | null = null;

  constructor(directory: string) {
    this.directory = directory;
    this.file = path.join(directory, DATA_FILE_NAME);
  }

  async load(): Promise<Database | null> {
    if (this.cached) return this.cached;
    if (!fs.existsSync(this.file)) return null;

    this.cached = parseDatabase(fs.readFileSync(this.file, "utf8"), this.file);
    return this.cached;
  }

  async save(database: Database): Promise<void> {
    this.cached = database;

    try {
      fs.mkdirSync(this.directory, { recursive: true });
      const tempFile = `${this.file}.tmp`;
      fs.writeFileSync(tempFile, JSON.stringify(database, null, 2), "utf8");
      fs.renameSync(tempFile, this.file);
    } catch (error) {
      console.error(`Gagal menyimpan data ke ${this.file}. Perubahan hanya tersimpan di memori.`, error);
    }
  }
}

export type S3StorageOptions = {
  bucket: string;
  region?: string;
  endpoint?: string;
};

export class S3Storage implements DataStorage {
  private readonly client: S3Client;
  private readonly bucket: string;
  private cached: Database | null = null;
  private etag: string | undefined;

  constructor(options: S3StorageOptions) {
    this.bucket = options.bucket;
    this.client = new S3Client({
      region: options.region,
      endpoint: options.endpoint,
      forcePathStyle: Boolean(options.endpoint),
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
  }

  async load(): Promise<Database | null> {
    try {
      const response = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: DATA_FILE_NAME,
          IfNoneMatch: this.cached ? this.etag : undefined,
        })
      );
      const body = await response.Body?.transformToString();
      if (!body) return null;

      this.cached = parseDatabase(body, `s3://${this.bucket}/${DATA_FILE_NAME}`);
      this.etag = response.ETag;
      return this.cached;
    } catch (error) {
      if (this.cached && hasS3Status(error, "NotModified", 304)) return this.cached;
      this.reset();
      if (hasS3Status(error, "NoSuchKey", 404)) return null;
      throw error;
    }
  }

  async save(database: Database): Promise<void> {
    try {
      const response = await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: DATA_FILE_NAME,
          Body: JSON.stringify(database, null, 2),
          ContentType: "application/json",
        })
      );
      this.cached = database;
      this.etag = response.ETag;
    } catch (error) {
      this.reset();
      throw error;
    }
  }

  private reset(): void {
    this.cached = null;
    this.etag = undefined;
  }
}

export function createStorage(): DataStorage {
  const bucket = process.env.DATA_S3_BUCKET;
  if (bucket) {
    return new S3Storage({
      bucket,
      region: process.env.DATA_S3_REGION || process.env.AWS_REGION || undefined,
      endpoint: process.env.DATA_S3_ENDPOINT || undefined,
    });
  }

  const directory = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(process.cwd(), "data");
  return new FileStorage(directory);
}
