import React from 'react';
import { notFound } from 'next/navigation';
import { getBlogPostBySlug, getAllBlogPosts, hydrateDbFromSupabase } from '@/core/db/store';
import { SubpageThemeWrapper } from '@/core/storefront/SubpageThemeWrapper';
import { BlogPostClientView } from './BlogPostClientView';

export const revalidate = 0;

interface PageProps {
  params: Promise<{ slug: string }>;
}

export default async function BlogPostDetailPage(props: PageProps) {
  await hydrateDbFromSupabase();
  const { slug } = await props.params;
  const post = getBlogPostBySlug(slug);

  if (!post) {
    notFound();
  }

  const allPosts = getAllBlogPosts();
  const relatedPosts = allPosts.filter((p) => p.id !== post.id).slice(0, 2);

  return (
    <SubpageThemeWrapper activeNav="blog" showNavHeader={true} showFooter={true} showSimulator={true}>
      <BlogPostClientView post={post} relatedPosts={relatedPosts} />
    </SubpageThemeWrapper>
  );
}
