/** Topic article (built in the background; polled while it is being written) and topic questions. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type { ArticleLanguage, ArticleLevel, TopicArticle } from '../../types';

export const articleKey = (topicId: string, language: ArticleLanguage, level: ArticleLevel) =>
  ['topic-article', topicId, language, level] as const;

export const useTopicArticle = (topicId: string, language: ArticleLanguage, level: ArticleLevel = 'moderate') =>
  useQuery({
    queryKey: articleKey(topicId, language, level),
    queryFn: () => api.get<TopicArticle>(`/syllabus/topics/${topicId}/article?language=${language}&level=${level}`),
    enabled: Boolean(topicId),
    refetchInterval: (query) => {
      const d = query.state.data;
      if (d?.status === 'generating') return 1500;  // readable in ~10-15 s: show it the moment it is saved
      if (d?.models?.deepening) return 3000;  // the full version follows ~10-20 s later
      return d?.models?.checking ? 15000 : false;  // citations still being checked (13R-K)
    },
  });

export function useBuildArticle(topicId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { language: ArticleLanguage; level: ArticleLevel; refresh?: boolean }) =>
      api.post<{ status: string; language: ArticleLanguage }>(`/syllabus/topics/${topicId}/article`, body),
    onSuccess: (_, body) => void qc.invalidateQueries({ queryKey: articleKey(topicId, body.language, body.level) }),
  });
}
