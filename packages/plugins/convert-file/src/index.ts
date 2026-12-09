import { VinxPlugin } from '@vinx/sdk';
import ConvertFileTab from './ConvertFileTab.vue';

const plugin: VinxPlugin = {
  manifest: {
    id: 'convert-file',
    name: 'Convert File',
    version: '0.1.0',
    description: 'Convert Excel files to Markdown (.md) or CSV (.csv)',
  },
  component: ConvertFileTab,
};

export default plugin;
