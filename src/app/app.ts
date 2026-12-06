import { Component } from '@angular/core';
import { MapEditor } from './editor/map-editor/map-editor';

@Component({
  selector: 'app-root',
  imports: [MapEditor],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App {}
