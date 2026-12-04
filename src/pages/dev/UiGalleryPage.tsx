import React, { useState } from 'react';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, EmptyState, Input, Select, StatusPill, Switch } from '../../components/ui';
import { useLocale } from '../../context/LocaleContext';

/** Development-only gallery. The production build does not import this module. */
export const UiGalleryPage: React.FC = () => {
  const { dir, setLocale, locale } = useLocale();
  const [enabled, setEnabled] = useState(false);
  return (
    <div className="min-h-screen bg-surface-page p-6" dir={dir}>
      <div className="mx-auto flex max-w-3xl flex-col gap-4">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-bold text-text-heading">UI gallery</h1>
          <Button variant="outline" onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar', { persist: false })}>
            {dir}
          </Button>
        </div>
        <Card>
          <CardHeader><CardTitle>Controls</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <Button>Primary</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="outline">Outline</Button>
              <Button variant="danger">Danger</Button>
              <Button disabled>Disabled</Button>
              <Button isLoading>Loading</Button>
            </div>
            <Input label="Input" placeholder="Value" />
            <Input label="Error" error="Required" />
            <Select label="Select" defaultValue="a"><option value="a">A</option></Select>
            <Switch checked={enabled} onCheckedChange={setEnabled} label="Switch" />
            <div className="flex gap-2">
              <Badge>Badge</Badge>
              <StatusPill status="pending">Pending</StatusPill>
            </div>
            <EmptyState title="Empty" description="Nothing here yet." />
          </CardContent>
        </Card>
      </div>
    </div>
  );
};
