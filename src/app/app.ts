import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { MapEditor } from './editor/map-editor/map-editor';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, MapEditor],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App {}
