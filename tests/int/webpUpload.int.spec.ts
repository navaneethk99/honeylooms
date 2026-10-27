import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'

import type { Config, File as PayloadFile, PayloadRequest, SanitizedCollectionConfig } from 'payload'
import { s3Storage } from '@payloadcms/storage-s3'
import sharp from 'sharp'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { convertImageFileToWebP } from '@/hooks/convertImageUploadToWebP'

const temporaryDirectories: string[] = []

const createFile = (data: Buffer, name: string, mimetype: string): PayloadFile => ({
  data,
  mimetype,
  name,
  size: data.length,
})

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { force: true, recursive: true })),
  )
})

describe('WebP upload conversion', () => {
  it.each([
    ['png', 'image/png'],
    ['jpeg', 'image/jpeg'],
  ] as const)('converts a %s upload and its metadata', async (format, mimetype) => {
    const source = await sharp({
      create: {
        background: { alpha: 0.5, b: 30, g: 20, r: 10 },
        channels: 4,
        height: 12,
        width: 16,
      },
    })
      [format]()
      .toBuffer()

    const converted = await convertImageFileToWebP(createFile(source, `sample.${format}`, mimetype))

    expect(converted.name).toBe('sample.webp')
    expect(converted.mimetype).toBe('image/webp')
    expect(converted.size).toBe(converted.data.length)
    expect((await sharp(converted.data).metadata()).format).toBe('webp')
  })

  it('rasterizes SVG uploads to WebP', async () => {
    const source = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="20" height="10" fill="red"/></svg>',
    )

    const converted = await convertImageFileToWebP(
      createFile(source, 'vector.logo.svg', 'image/svg+xml'),
    )

    expect(converted.name).toBe('vector.logo.webp')
    expect((await sharp(converted.data).metadata()).format).toBe('webp')
  })

  it('normalizes existing WebP metadata without recompressing it', async () => {
    const source = await sharp({
      create: {
        background: 'blue',
        channels: 3,
        height: 8,
        width: 8,
      },
    })
      .webp()
      .toBuffer()

    const converted = await convertImageFileToWebP(
      createFile(source, 'already-webp.jpeg', 'image/webp'),
    )

    expect(converted.name).toBe('already-webp.webp')
    expect(converted.data).toEqual(source)
  })

  it('leaves videos and other non-image uploads unchanged', async () => {
    const video = {
      ...createFile(Buffer.from('video'), 'clip.mp4', 'video/mp4'),
      clientUploadContext: { prefix: 'gallery' },
    }

    expect(await convertImageFileToWebP(video)).toBe(video)
  })

  it('stores both WebP files after a direct-to-R2 JPG upload', async () => {
    const source = await sharp({
      create: { background: 'red', channels: 3, width: 962, height: 1280 },
    })
      .jpeg()
      .toBuffer()
    const file = await convertImageFileToWebP({
      ...createFile(source, 'Image 27-10-26 at 9.09\u202fPM.jpg', 'image/jpeg'),
      clientUploadContext: { prefix: 'gallery' },
    })
    const preview = await sharp(file.data)
      .resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 60 })
      .toBuffer()
    const previewFilename = file.name.replace('.webp', '-481x640.webp')
    const handle = vi.fn(async (_request: { path: string; body?: unknown }) => ({
      response: { statusCode: 200, headers: { etag: '"test"' }, body: Readable.from([]) },
    }))
    // Exercise Payload's actual cloud-storage hooks and S3 adapter, with only
    // the HTTP transport replaced. No database or live bucket is required.
    const config = await s3Storage({
      bucket: 'test-gallery',
      clientCacheKey: 'webp-upload-regression',
      clientUploads: true,
      collections: { gallery: { prefix: 'gallery' } },
      config: {
        endpoint: 'https://r2.example.com',
        region: 'auto',
        forcePathStyle: true,
        credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
        requestHandler: { handle },
      },
    })({ collections: [{ slug: 'gallery', fields: [], upload: true }] } as unknown as Config)
    const collection = config.collections![0] as SanitizedCollectionConfig
    const doc = {
      id: 1,
      filename: file.name,
      mimeType: file.mimetype,
      prefix: 'gallery',
      sizes: { preview: { filename: previewFilename, mimeType: 'image/webp' } },
    }
    const req = {
      file,
      payloadUploadSizes: { preview },
      context: {},
      payload: { update: vi.fn(), logger: { error: vi.fn() } },
    } as unknown as PayloadRequest

    for (const hook of collection.hooks?.afterChange ?? []) {
      await hook({
        collection,
        context: req.context,
        data: doc,
        doc,
        operation: 'create',
        previousDoc: {},
        req,
      })
    }

    expect(handle).toHaveBeenCalledTimes(2)
    const uploads = handle.mock.calls.map(([request]) => ({
      path: decodeURIComponent(request.path),
      data: request.body,
    }))
    expect(uploads).toEqual(
      expect.arrayContaining([
        { path: `/test-gallery/gallery/${file.name}`, data: file.data },
        { path: `/test-gallery/gallery/${previewFilename}`, data: preview },
      ]),
    )
    expect(await sharp(file.data).metadata()).toMatchObject({
      format: 'webp',
      width: 962,
      height: 1280,
    })
    expect(await sharp(preview).metadata()).toMatchObject({
      format: 'webp',
      width: 481,
      height: 640,
    })
  })

  it('converts temp-file uploads in place', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'honeylooms-webp-'))
    temporaryDirectories.push(directory)
    const tempFilePath = path.join(directory, 'upload')
    const source = await sharp({
      create: {
        background: 'green',
        channels: 3,
        height: 8,
        width: 8,
      },
    })
      .png()
      .toBuffer()
    await writeFile(tempFilePath, source)

    const converted = await convertImageFileToWebP({
      ...createFile(Buffer.alloc(0), 'temp.png', 'image/png'),
      tempFilePath,
    })

    expect(converted.tempFilePath).toBe(tempFilePath)
    expect((await sharp(await readFile(tempFilePath)).metadata()).format).toBe('webp')
  })

  it('rejects declared images that cannot be converted', async () => {
    const invalidImage = createFile(Buffer.from('not an image'), 'broken.png', 'image/png')

    await expect(convertImageFileToWebP(invalidImage)).rejects.toMatchObject({
      message: 'The uploaded image format could not be converted to WebP.',
      status: 400,
    })
  })
})
